const { execFile, execFileSync } = require('child_process');
const { promisify } = require('util');
const os = require('os');
const env = require('../config/env');
const AppError = require('../errors/AppError');

const execFileAsync = promisify(execFile);
const cfg = env.media;

// Only these two binaries are ever run through here. (A mutable Set so a
// test can add a harmless probe binary; nothing in the app does.)
const ALLOWED_BINARIES = new Set(['ffmpeg', 'ffprobe']);

const MAX_STDIO_BYTES = 5 * 1024 * 1024;

// ---------------------------------------------------------------------
// Capability detection. Kernel-level protections depend on the host, so
// they're PROBED (by actually trying them) rather than assumed, done once,
// and reported at startup. Anything the host can't do degrades to the
// layers that still apply instead of breaking video generation - but the
// gap is visible in the logs, not silent.
// ---------------------------------------------------------------------
const probe = (command, args) => {
  try {
    execFileSync(command, args, { stdio: 'ignore', timeout: 5000, env: { PATH: process.env.PATH } });
    return true;
  } catch {
    return false;
  }
};

let capabilities = null;
const detectCapabilities = () => {
  if (capabilities) return capabilities;
  const caps = { resourceLimits: false, networkIsolation: null, notes: [] };

  if (cfg.sandbox === 'off') {
    caps.notes.push('MEDIA_SANDBOX=off: kernel-level protections disabled');
  } else if (process.platform !== 'linux') {
    caps.notes.push(`kernel-level protections are Linux-only (this host is ${process.platform})`);
  } else {
    caps.resourceLimits = probe('prlimit', ['--core=0', '--', 'true']);
    if (!caps.resourceLimits) caps.notes.push('prlimit not available: no CPU/memory/file-size caps');

    // Prefer mapping the current user to itself: the child gets no extra
    // privileges even inside its namespace. Fall back to the older
    // "root inside the namespace" mapping only if that's all the host has.
    if (probe('unshare', ['--user', '--map-current-user', '--net', 'true'])) {
      caps.networkIsolation = 'map-current-user';
    } else if (probe('unshare', ['-r', '-n', 'true'])) {
      caps.networkIsolation = 'root-map';
    } else {
      caps.notes.push(
        'network isolation unavailable (unprivileged user namespaces are disabled on this host, e.g. Ubuntu 24.04 default) - ffmpeg still cannot reach the network via its protocol allowlist'
      );
    }
  }
  capabilities = caps;
  return caps;
};

const maxConcurrent = () => cfg.maxConcurrent || Math.max(1, Math.min(2, os.cpus().length));

const getSandboxStatus = () => {
  const caps = detectCapabilities();
  return {
    scrubbedEnvironment: true,
    protocolAllowlist: 'file only',
    timeoutSeconds: Math.round(cfg.timeoutMs / 1000),
    maxConcurrent: maxConcurrent(),
    resourceLimits: caps.resourceLimits,
    networkIsolation: caps.networkIsolation || 'off',
    notes: caps.notes,
  };
};

const describeSandbox = () => {
  const s = getSandboxStatus();
  return (
    `[media] ffmpeg containment: scrubbed env, file-only protocols, ${s.timeoutSeconds}s timeout, ` +
    `max ${s.maxConcurrent} concurrent | kernel limits: ${s.resourceLimits ? 'ON' : 'off'} | ` +
    `network isolation: ${s.networkIsolation === 'off' ? 'off' : `ON (${s.networkIsolation})`}` +
    (s.notes.length ? `\n[media]   note: ${s.notes.join('\n[media]   note: ')}` : '')
  );
};

// ---------------------------------------------------------------------
// The environment the child sees. ffmpeg needs none of the app's secrets
// (DB password, JWT/encryption keys, API keys...), so it gets none: a
// vulnerable or subverted ffmpeg starts with nothing worth stealing.
// ---------------------------------------------------------------------
const scrubbedEnv = () => ({
  PATH: process.env.PATH,
  HOME: os.tmpdir(), // fontconfig (drawtext captions) wants a writable home
  LANG: 'C',
  LC_ALL: 'C',
  // Only a path to the font list (not a secret): lets drawtext captions find the bundled fonts too.
  ...(process.env.FONTCONFIG_FILE ? { FONTCONFIG_FILE: process.env.FONTCONFIG_FILE } : {}),
});

// ---------------------------------------------------------------------
// Argument hardening.
//  - ffmpeg: never read stdin, quiet output (so a failure's message is the
//    real error, not a banner), and restrict every input to the plain
//    `file` protocol. All of this app's inputs are local files, so this
//    costs nothing - but it closes off http/ftp/concat-style fetching if a
//    crafted file ever tries to make ffmpeg go and read something.
// ---------------------------------------------------------------------
const hardenArgs = (binary, args) => {
  if (binary === 'ffmpeg') {
    const out = ['-nostdin', '-hide_banner', '-nostats', '-loglevel', 'error', '-y'];
    for (const arg of args) {
      if (arg === '-i') out.push('-protocol_whitelist', 'file');
      out.push(arg);
    }
    return out;
  }
  if (binary === 'ffprobe') return ['-hide_banner', '-protocol_whitelist', 'file', ...args];
  return args;
};

// Builds the exact command that will run: [prlimit caps] -> [unshare
// network namespace] -> binary. Exposed for testing.
const buildPlan = (binary, args) => {
  if (!ALLOWED_BINARIES.has(binary)) throw new Error(`Refusing to run non-media binary "${binary}".`);
  const caps = detectCapabilities();

  let command = binary;
  let commandArgs = hardenArgs(binary, args);

  if (caps.networkIsolation) {
    const flags = caps.networkIsolation === 'map-current-user' ? ['--user', '--map-current-user', '--net'] : ['-r', '-n'];
    commandArgs = [...flags, '--', command, ...commandArgs];
    command = 'unshare';
  }

  if (caps.resourceLimits) {
    const cores = Math.max(1, os.cpus().length);
    const cpuSeconds = Math.ceil(cfg.timeoutMs / 1000) * cores + 10; // CPU time across all threads
    commandArgs = [
      `--cpu=${cpuSeconds}`,
      `--as=${cfg.maxMemoryMb * 1024 * 1024}`,
      `--fsize=${cfg.maxOutputMb * 1024 * 1024}`,
      '--core=0',
      '--',
      command,
      ...commandArgs,
    ];
    command = 'prlimit';
  }

  return {
    command,
    args: commandArgs,
    options: {
      env: scrubbedEnv(),
      cwd: os.tmpdir(), // not the app's directory, which holds .env
      timeout: cfg.timeoutMs,
      killSignal: 'SIGKILL',
      maxBuffer: MAX_STDIO_BYTES,
      windowsHide: true,
    },
  };
};

// ---------------------------------------------------------------------
// Concurrency: each ffmpeg can use a lot of CPU and memory, and the
// endpoint that triggers it is user-reachable. A small fixed number run at
// once; a bounded queue waits behind them; beyond that, fail fast with a
// clear "busy" rather than piling up processes until the box falls over.
// ---------------------------------------------------------------------
let active = 0;
const waiters = [];

const acquire = () =>
  new Promise((resolve, reject) => {
    if (active < maxConcurrent()) {
      active += 1;
      return resolve();
    }
    if (waiters.length >= cfg.maxQueue) {
      return reject(new AppError('Video processing is busy right now. Please try again in a minute.', 503, 'SERVICE_BUSY'));
    }
    waiters.push(resolve); // the slot is handed straight over on release
    return undefined;
  });

const release = () => {
  const next = waiters.shift();
  if (next) next();
  else active -= 1;
};

const describeFailure = (binary, err) => {
  const tail = String(err.stderr || err.message || '').trim().slice(-500);
  if (err.code === 'ENOENT') return `${binary} is not installed on this server.`;
  if (err.killed && err.signal === 'SIGKILL') {
    return `${binary} timed out after ${Math.round(cfg.timeoutMs / 1000)}s and was stopped.`;
  }
  if (err.signal === 'SIGXCPU') return `${binary} used more CPU time than allowed and was stopped.`;
  if (err.signal === 'SIGXFSZ') return `${binary} tried to write a larger file than allowed and was stopped.`;
  return `${binary} failed: ${tail}`;
};

const execute = async (binary, args) => {
  await acquire();
  try {
    const plan = buildPlan(binary, args);
    return await execFileAsync(plan.command, plan.args, plan.options);
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new Error(describeFailure(binary, err));
  } finally {
    release();
  }
};

const runFfmpeg = (args) => execute('ffmpeg', args);
const runFfprobe = (args) => execute('ffprobe', args);

module.exports = {
  runFfmpeg,
  runFfprobe,
  getSandboxStatus,
  describeSandbox,
  _internal: { buildPlan, scrubbedEnv, detectCapabilities, execute, ALLOWED_BINARIES, hardenArgs },
};

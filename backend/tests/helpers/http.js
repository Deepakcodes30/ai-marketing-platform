require('./env');
const app = require('../../src/app');

// Starts the real Express app on a random local port.
const start = async () => {
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { token, body, headers = {}, raw } = {}) => {
    const res = await fetch(`${base}/api/v1${path}`, {
      method,
      headers: { ...(body && !raw ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: raw || (body ? JSON.stringify(body) : undefined),
    });
    let json = null;
    const text = await res.text();
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, headers: res.headers, cookies: res.headers.getSetCookie ? res.headers.getSetCookie() : [] };
  };
  return { base, call, close: () => new Promise((r) => server.close(r)), app };
};

module.exports = { start };

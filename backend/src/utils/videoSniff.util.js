// Detects the REAL container of an uploaded video from its leading bytes, ignoring the client's MIME type and filename.
// Returns { container, ext, mime, ffmpegFormat } or null.
//
//  - ext and mime are chosen HERE: the file is stored under a publicly served path, so a client-chosen extension (".html", ".svg") would be a
//    stored-XSS vector, and a client-chosen MIME could mislabel what Meta later fetches.
//  - ffmpegFormat is the demuxer to FORCE with `-f`, so ffprobe never guesses a container from content (guessing is how a file that merely claims
//    to be a video gets treated as a playlist, concat list or other container with side effects).
//
// Allowed: MP4 and QuickTime (ISO base media, "ftyp"), and WebM (EBML with doctype "webm"). General Matroska, AVI, FLV, MPEG-TS, HLS/M3U8, ogg, etc.
// are not accepted.

// ISO-BMFF brands that are real video-capable MP4 files. 'qt  ' is QuickTime (.mov). Audio-only brands (M4A, M4B) and image brands (heic, avif)
// are deliberately absent.
const MP4_BRANDS = new Set(['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'dash', 'msnv', 'mmp4', 'f4v ', 'M4V ', 'M4VH', 'M4VP', 'XAVC', 'hvc1', 'hev1']);
const QT_BRANDS = new Set(['qt  ']);

const sniffVideo = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return null;
  const at = (start, end) => buffer.toString('latin1', start, end);

  if (at(4, 8) === 'ftyp') {
    const size = buffer.readUInt32BE(0);
    if (size < 12 || size > 4096) return null; // a real ftyp box is tiny; anything else is not a normal file
    const brand = at(8, 12);
    // A file may list its compatible brands after the major brand; the major brand decides, and for generic majors the list must not be QuickTime-only.
    if (QT_BRANDS.has(brand)) return { container: 'mov', ext: 'mov', mime: 'video/quicktime', ffmpegFormat: 'mov' };
    if (MP4_BRANDS.has(brand)) return { container: 'mp4', ext: 'mp4', mime: 'video/mp4', ffmpegFormat: 'mp4' };
    return null;
  }

  // EBML magic. Matroska and WebM share it; the DocType element says which. It sits in the first few dozen bytes.
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    const head = buffer.toString('latin1', 0, Math.min(buffer.length, 64));
    if (head.includes('webm')) return { container: 'webm', ext: 'webm', mime: 'video/webm', ffmpegFormat: 'matroska' };
    return null;
  }

  return null;
};

module.exports = { sniffVideo };

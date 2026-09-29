// Recognizes a small allowlist of plain audio formats from their leading
// bytes. Returns { ext, ffmpegFormat, label } or null.
//
//  - ext is chosen HERE, never taken from the upload's filename: the file
//    gets stored under a publicly served path, so a client-chosen ".html"
//    or ".svg" would be a stored-XSS vector.
//  - ffmpegFormat is the demuxer to FORCE with `-f`, so ffmpeg never
//    guesses a format from the extension or by probing content - guessing
//    is what lets a file that merely claims to be audio be treated as a
//    playlist or other container with side effects.
//
// Anything else, including playlists (.m3u8), concat lists, images,
// scripts, and random bytes, returns null.
const sniffAudio = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  const at = (start, end) => buffer.toString('latin1', start, end);

  if (at(0, 4) === 'RIFF' && at(8, 12) === 'WAVE') return { ext: '.wav', ffmpegFormat: 'wav', label: 'WAV' };
  if (at(0, 4) === 'OggS') return { ext: '.ogg', ffmpegFormat: 'ogg', label: 'Ogg' };
  if (at(0, 4) === 'fLaC') return { ext: '.flac', ffmpegFormat: 'flac', label: 'FLAC' };

  // MP4 / M4A: "ftyp" at offset 4 with an audio-capable brand.
  if (at(4, 8) === 'ftyp') {
    const brand = at(8, 12);
    if (['M4A ', 'M4B ', 'mp42', 'mp41', 'isom', 'iso2'].includes(brand)) {
      return { ext: '.m4a', ffmpegFormat: 'mov', label: 'M4A/MP4 audio' };
    }
    return null;
  }

  // MP3 with an ID3v2 tag in front.
  if (at(0, 3) === 'ID3') return { ext: '.mp3', ffmpegFormat: 'mp3', label: 'MP3' };

  // Bare MPEG audio / ADTS AAC: 11 sync bits (0xFFE...) at offset 0.
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) {
    const layer = (buffer[1] >> 1) & 0x03;
    const version = (buffer[1] >> 3) & 0x03;
    // Layer bits 00 mean ADTS AAC; nonzero are MPEG audio layers I-III.
    if (layer === 0 && (buffer[1] & 0xf6) === 0xf0) return { ext: '.aac', ffmpegFormat: 'aac', label: 'AAC' };
    if (layer !== 0 && version !== 1) return { ext: '.mp3', ffmpegFormat: 'mp3', label: 'MP3' };
  }

  return null;
};

module.exports = { sniffAudio };

// Where uploaded reference photos are kept: creative-references/<business>/<file>. The business in the key is who may see it.
const path = require('path');

const FOLDER = 'creative-references';
const ownerOf = (key) => { const m = new RegExp(`^(?:ai-marketing-platform/)?${FOLDER}/(\\d+)/[^/]+$`).exec(String(key || '')); return m ? Number(m[1]) : null; };
const isReferenceKey = (key) => new RegExp(`^(?:ai-marketing-platform/)?${FOLDER}(?:/|$)`).test(String(key || ''));

// Does a request under /uploads ask for that folder, however it is spelled? (%63reative-references, //, /x/../, capitals, backslashes)
const asksForReferences = (requestPath) => {
  let text = String(requestPath || '');
  try { text = decodeURIComponent(text); } catch { return false; } // the file server refuses a malformed address itself
  return path.posix.normalize(`/${text.replace(/\\/g, '/')}`).toLowerCase().split('/')[1] === FOLDER;
};

module.exports = { FOLDER, ownerOf, isReferenceKey, asksForReferences };

const crypto = require('crypto');
const env = require('../config/env');

const ALGORITHM = 'aes-256-gcm';

// env.encryptionKey must be a 32-byte value, hex-encoded (64 hex chars).
// Generate one with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
const getKey = () => {
  const key = env.encryptionKey;
  if (!key || key.length !== 64) {
    throw new Error(
      'ENCRYPTION_KEY is missing or invalid - must be a 64-character hex string (32 bytes). ' +
        'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    );
  }
  return Buffer.from(key, 'hex');
};

// Returns a single string "iv:authTag:ciphertext" (all hex) so it stores
// cleanly in one TEXT column without needing separate fields.
const encrypt = (plaintext) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
};

const decrypt = (stored) => {
  const [ivHex, authTagHex, encryptedHex] = stored.split(':');
  const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(encryptedHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
};

module.exports = { encrypt, decrypt };

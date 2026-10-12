const axios = require('axios');
const env = require('../../config/env');

const ENDPOINT = 'https://texttospeech.googleapis.com/v1/text:synthesize';

// synthesizeSpeech(text) -> Buffer (MP3 audio)
//
// IMPORTANT: untested against a real endpoint — same network restriction
// as the image provider (no route to Google's API from this sandbox at
// all). Unlike the image situation, this is a long-standing, stable REST
// API shape (input/voice/audioConfig), not a newer method that turned out
// to be deprecated — so the main real uncertainty is whether the API key
// in use has Cloud Text-to-Speech enabled, not the request shape itself.
// A 403/"API not enabled" error means exactly that: enable the Cloud
// Text-to-Speech API on the Google Cloud project tied to the key, or set
// TTS_GOOGLE_API_KEY to a different key that has it enabled.
const VOICE = { languageCode: 'en-US', name: 'en-US-Standard-D', ssmlGender: 'MALE' };

const synthesizeSpeech = async (text) => {
  const startedAt = Date.now();
  // Measured like every other paid call (characters sent are what speech is billed on), but errors are passed on exactly as before.
  const meter = (status) => { try { require('../metering/aiMeter.service').record({ kind: 'speech', provider: 'google-tts', model: VOICE.name, operation: 'synthesizeSpeech', status, durationMs: Date.now() - startedAt, usage: { characters: String(text || '').length } }); } catch (e) { /* measurement never affects the call */ } };
  let response;
  try {
    response = await axios.post(`${ENDPOINT}?key=${env.tts.googleApiKey}`, {
      input: { text },
      voice: VOICE,
      audioConfig: { audioEncoding: 'MP3' },
    });
  } catch (err) { meter('error'); throw err; }
  meter('ok');

  if (!response.data?.audioContent) {
    throw new Error('Text-to-speech returned no audio data.');
  }

  return Buffer.from(response.data.audioContent, 'base64');
};

module.exports = { synthesizeSpeech };

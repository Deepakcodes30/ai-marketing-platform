const axios = require('axios');
const env = require('../../config/env');
const { guardProviderCall } = require('../../utils/aiLog.util');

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

// Characters are counted the way a person counts them (Unicode code points), not as UTF-16 units, so emoji and other characters outside the basic plane are not double counted.
const countChars = (text) => Array.from(String(text || '')).length;

const synthesizeSpeech = async (text) => {
  // Goes through the same guard as every other paid call: it is measured, it counts against the daily cap for automatic work, and a failure reaches callers as a
  // typed error that carries no request details. The API key travels in a header, never in the URL, so no error, log line or proxy record can contain it.
  // Usage is reported only when the call succeeded: a rejected request is not billed, so it must not be priced as if it were.
  return guardProviderCall({ kind: 'speech', provider: 'google-tts', model: VOICE.name, operation: 'synthesizeSpeech', promptChars: countChars(text) }, async (report) => {
    const response = await axios.post(ENDPOINT, {
      input: { text },
      voice: VOICE,
      audioConfig: { audioEncoding: 'MP3' },
    }, { headers: { 'x-goog-api-key': env.tts.googleApiKey }, timeout: 60000 });
    report({ characters: countChars(text) });

    if (!response.data?.audioContent) {
      const none = new Error('Text-to-speech returned no audio data.');
      none.aiSafeMessage = true; // our own words
      throw none;
    }
    return Buffer.from(response.data.audioContent, 'base64');
  });
};

module.exports = { synthesizeSpeech, countChars };

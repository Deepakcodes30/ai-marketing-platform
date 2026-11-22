require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const t = require('../../src/utils/qualityToken.util');

const mk = (over = {}) => t.sign({ organizationId: 7, text: 'Hello world', hashtags: ['#a'], status: 'passed', evaluationId: 3, provenance: { pipeline: 'x' }, ...over });

describe('the signed quality note: the browser cannot say "passed" for text the server did not check', () => {
  test('a token for the same text is accepted and carries the verdict', () => {
    const v = t.verify(mk(), { organizationId: 7, text: 'Hello world', hashtags: ['#a'] });
    assert.equal(v.status, 'passed'); assert.equal(v.sameText, true); assert.equal(v.evaluationId, 3);
  });
  test('edited text keeps the note but is marked as a different text', () => {
    assert.equal(t.verify(mk(), { organizationId: 7, text: 'Hello world!', hashtags: ['#a'] }).sameText, false);
  });
  test('another workspace, a forged status, a cut token or a missing one are all refused', () => {
    assert.equal(t.verify(mk(), { organizationId: 8, text: 'Hello world', hashtags: ['#a'] }), null);
    const [p, m] = mk({ status: 'failed' }).split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), s: 'passed' })).toString('base64url');
    assert.equal(t.verify(`${forged}.${m}`, { organizationId: 7, text: 'Hello world', hashtags: ['#a'] }), null);
    assert.equal(t.verify(`${p}.`, { organizationId: 7, text: 'Hello world', hashtags: ['#a'] }), null);
    assert.equal(t.verify(undefined, { organizationId: 7, text: 'x' }), null);
    assert.equal(t.verify('nonsense', { organizationId: 7, text: 'x' }), null);
  });
  test('an expired token is refused', () => {
    const token = mk(); const real = Date.now; Date.now = () => real() + 49 * 3600 * 1000;
    try { assert.equal(t.verify(token, { organizationId: 7, text: 'Hello world', hashtags: ['#a'] }), null); } finally { Date.now = real; }
  });
});

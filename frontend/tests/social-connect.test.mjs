// The Social accounts screen: one card per way of connecting, driven by what the server says it supports.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = (f) => readFileSync(join(SRC, f), 'utf8');

describe('social account connect cards', () => {
  const panel = read('components/settings/panels/SocialAccountsPanel.js');
  const api = read('store/api/socialAccountApi.js');

  test('the cards come from the server, not from a list written into the screen', () => {
    assert.match(panel, /useGetSocialProvidersQuery/);
    assert.match(panel, /providers\.map\(/);
    assert.doesNotMatch(panel, /const PLATFORMS = \[/, 'no hard-coded Facebook/Instagram list');
  });
  test('the API asks for a provider and keeps the old one-argument call working', () => {
    assert.match(api, /social-accounts\/providers/);
    assert.match(api, /connect-url\?provider=\$\{encodeURIComponent\(provider \|\| 'meta'\)\}/);
    assert.match(api, /typeof arg === 'object'/);
  });
  test('every account is listed (several Pages are several rows), each reconnecting with the option that connected it', () => {
    assert.match(panel, /accounts\.map\(\(account\) =>/);
    assert.match(panel, /handleConnect\(account\.providerId \|\| 'meta'\)/);
  });
  test('a notice after connecting (for example "no Instagram account is linked") is shown on screen', () => {
    assert.match(panel, /const \{ connected, error, notice \} = router\.query/);
    assert.match(panel, /setNoticeMessage\(safeDecode\(notice\)\)/);
    assert.match(panel, /noticeMessage &&/);
  });
  test('if the list of options cannot be loaded, the original Facebook Pages option is still offered', () => {
    assert.match(panel, /FALLBACK_PROVIDERS/);
    assert.match(panel, /providersFailed \? FALLBACK_PROVIDERS : \[\]/);
  });
  test('an option the server has no keys for says so instead of failing on click', () => {
    assert.match(panel, /provider\.configured \?/);
    assert.match(panel, /Not set up on this server yet/);
  });
  test('pause, resume, delete and the follower snapshot are all still there', () => {
    for (const h of ['usePauseSocialAccountMutation', 'useResumeSocialAccountMutation', 'useDisconnectSocialAccountMutation', 'useCaptureFollowerSnapshotsMutation']) assert.match(panel, new RegExp(h));
    assert.match(panel, /Pause connection/); assert.match(panel, /Resume connection/); assert.match(panel, /Permanently delete/);
  });
});

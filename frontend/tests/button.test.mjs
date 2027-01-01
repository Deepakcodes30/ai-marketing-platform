// A button that is working cannot be pressed again, whatever else its page says about it: a second click is a second paid AI request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the shared Button is off while it is loading, also when the page passes its own `disabled`', () => {
  const src = readFileSync(new URL('../src/components/common/Button.js', import.meta.url), 'utf8');
  assert.match(src, /function Button\(\{[^}]*\bdisabled\b/, 'taken out of the rest, so spreading cannot bring it back');
  assert.ok(src.indexOf('disabled={Boolean(isLoading || disabled)}') > src.indexOf('{...props}'), 'and set after them');
});

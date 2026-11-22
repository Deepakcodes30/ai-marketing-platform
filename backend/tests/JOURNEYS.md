# Journey tests: how they run without spending money

`tests/integration/journeys.test.js` walks the twelve real situations from the follow-up audit (Phase 6) from the goal to the approval.

## Why no ad spend is possible

Meta and Google only charge when an **active** ad is shown to people. This platform creates every campaign **paused**; a person switches it on in Meta Ads Manager or Google Ads. The journeys never reach delivery, and three layers make sure they cannot reach a real account either:

1. **No network.** `tests/helpers/env.js` makes any request to a non-local host throw `NETWORK BLOCKED`. Meta and Google are replaced by in-memory fakes (`fakeMeta.js`, `fakeGoogle.js`); the AI provider is mocked, so no credits are used. Tokens and ad accounts are made-up and the database is the throwaway test one.
2. **The fakes refuse spending.** `fakeMeta` throws `SPEND BLOCKED` for any request that asks for status `ACTIVE`. `fakeGoogle` throws for a campaign that is not `PAUSED` or any request to `ENABLE` one. A bug that tried to start spending fails the test that caused it.
3. **Every journey ends with a check.** After each test, `assertAllPaused()` confirms everything created on the fakes is still paused.

`describe('The spending safeguards themselves')` tests layers 1 and 2, so they cannot silently stop working.

## What this does not prove

That Meta or Google will *accept* our requests today (their policy review, API changes). Only a real account shows that, ideally a test or sandbox ad account that cannot serve ads, created by the account owner.

## Running

    cd backend && node --test --test-concurrency=1 tests/integration/journeys.test.js

(Always `--test-concurrency=1`: the integration tests share one test database.)

A `todo` test would be a known gap that is reported but does not fail the run (none at the moment).

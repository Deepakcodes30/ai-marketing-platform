# Live check against a Meta sandbox / Google test account

The automated tests use stand-ins for Meta and Google. They prove our logic, but not that **Meta and Google accept the exact requests we send**. This check does that, once, by hand,
on a **test account that cannot deliver ads or spend money**.

It cannot be run by the test suite and was not run by the developer who wrote it (no access to your accounts). You run it.

## Why it cannot spend money

1. A Meta **sandbox ad account** never delivers ads and needs no payment method. A Google Ads **test account** never serves ads and has no billing. (Both are the platforms' own rules.)
2. Everything the script creates is **PAUSED**, and a guard on the HTTP client refuses any request that asks Meta for `ACTIVE` or Google to `ENABLE` a campaign.
3. Nothing runs unless **you** set three things (below): a confirmation word, and the id of the test account on an allow-list. For Google it also asks Google itself and **refuses unless Google
   reports the account as a test account**.
4. Without `--go` it only **reads**. With `--go` it makes one tiny campaign, checks it, and **deletes it again** (also when something fails). Any leftover is named in the output.

## One-time setup: Meta

1. In your Meta app dashboard open **Marketing API → Tools** and create a **sandbox ad account** (one per app). Note its id (`act_...`). It must be linked to a Facebook Page you administer.
2. In this platform, connect that sandbox ad account under **Meta Ads settings**, and connect the Page. The workspace needs a **website** set (ads link to it).
3. Find the ids this platform uses: the ad account's **database id** and the Page's **social account id** (e.g. `SELECT id, meta_ad_account_id FROM meta_ad_accounts;` and
   `SELECT id, platform_account_id FROM social_accounts WHERE platform='facebook';`), plus the workspace id and the owner's user id.
4. Pick a **public https image** (any picture) for the ad.

**If your sandbox account is not in the platform's ad-account list after connecting** (Meta does not always list sandbox accounts), register it by hand. This only *reads* the account from
Meta using the login you already connected and saves one ad-account row; it creates nothing on Meta and is refused unless the account is on the allow-list:

```bash
export LIVE_SANDBOX_CONFIRM=I_AM_USING_A_TEST_ACCOUNT
export LIVE_SANDBOX_META_ACCOUNT_IDS=act_<sandbox number>
node scripts/live-sandbox-check.js --platform meta --register --org <workspace id> --user <owner id> --sandbox-account act_<sandbox number>          # dry run
node scripts/live-sandbox-check.js --platform meta --register --org <workspace id> --user <owner id> --sandbox-account act_<sandbox number> --go     # saves it
```

If Meta answers "(#200) Ad account owner has NOT grant ads_management or ads_read permission", the login saved by the normal Connect screen was not given access to the sandbox account. Generate
a token for it instead: open https://developers.facebook.com/tools/explorer, choose your app, "Get User Access Token", tick `ads_management`, `ads_read` and `business_management`, Generate, and
check that `GET act_<sandbox number>?fields=name,account_status` works there. Then give the token to the script without typing it into your shell history:

```bash
read -s LIVE_SANDBOX_META_TOKEN; export LIVE_SANDBOX_META_TOKEN      # paste the token, press Enter (nothing is shown)
node scripts/live-sandbox-check.js --platform meta --register ... --go
```

The token is saved encrypted with the ad account. Explorer tokens last only an hour or two, so run the live check soon after; if it expires, repeat this step.

It prints the new ad account id, which you then pass as `--ad-account`. Note the platform's background sync will also try to read this account; Meta's sandbox has no Insights API, so
expect harmless sync errors for it in the log. You can disconnect it in the platform when you are done.

Sandbox limits to expect: Meta supports only a subset of APIs there (no Insights, not visible in Ads Manager). If a step fails with "not supported in sandbox", that is a sandbox limit, not a
platform fault: send the output and we will tell the two apart.

## One-time setup: Google

1. Create a Google Ads **test manager account** (from `https://ads.google.com/nav/selectaccount?sf=mt`, with a Google login that has never opened Google Ads), then a **test client account**
   under it (separate from your real accounts). Google no longer issues developer tokens (sunset 2026-09-09): API access follows the Google Cloud project that owns the OAuth client, and a project
   with Test access is the one Google recommends for test accounts. Add the login as a test user on the OAuth consent screen (Audience) while the app is in Testing.
2. Connect the **test client account** in this platform (Google Ads settings). Note its 10-digit customer id.
3. Note the workspace id, the owner's user id and the account's database id (`SELECT id, google_customer_id FROM google_ad_accounts;`).

## Run it (from the backend folder, with your normal `.env`; use a staging copy if `NODE_ENV=production`)

```bash
export LIVE_SANDBOX_CONFIRM=I_AM_USING_A_TEST_ACCOUNT
export LIVE_SANDBOX_META_ACCOUNT_IDS=act_1234567890          # the SANDBOX account only
export LIVE_SANDBOX_GOOGLE_CUSTOMER_IDS=1234567890           # the TEST client account only

# 1) dry run (reads only): confirms the token works and shows what it would do
node scripts/live-sandbox-check.js --platform meta --org 1 --user 1 --ad-account 7 --page 3 --image-url https://example.com/picture.png
node scripts/live-sandbox-check.js --platform google --org 1 --user 1 --ad-account 4 --final-url https://your-site.example/

# 2) the real check: one paused campaign, read back, then deleted
node scripts/live-sandbox-check.js --platform meta   ... --go
node scripts/live-sandbox-check.js --platform google ... --go
```

`--budget` is optional (default 5, maximum 50, in the account's currency).

Exit code `0` = every step passed; `1` = something failed (read the `FAIL` lines); `2` = bad arguments.

## What a pass means, and what it does not

- **PASS** means Meta (or Google) accepted our campaign, ad set(s) and ad through the platform's own approval code, they were created **paused**, and they were removed.
- It does **not** show ads would be approved by review, would deliver, or would perform: test accounts do not deliver, and the platform never promises results.
- It checks one simple campaign (Meta: traffic; Google: Search). More complex shapes (Performance Max, video, carousels) are covered by the automated tests only.

## If it fails

Send the printed output (it contains no secrets). The line after `FAIL` is the message Meta or Google returned. If a `Cleanup` line fails, it tells you which campaign to delete by hand in the
test account.

## "This Page is not available for this ad account" on a Meta sandbox

The platform asks Meta (`GET act_N/promote_pages`) which Pages an ad account may advertise as, and refuses anything not listed. That is right for real accounts. Meta's sandbox accounts return an
empty list, so the check always refuses them. Add `--assume-page-eligible` to the `--go` command: that single read-only request, for the allow-listed sandbox account only, is answered locally with the
Page you pass in `--page`. Everything else (campaign, ad set, creative, ad) still goes to Meta for real. Production code is not changed.


## Status of the live checks (as of 2026-11-26)

- **Meta sandbox: partly confirmed.** Meta accepted our campaign request and our ad set request (with a budget above INR's minimum), and deleting the campaign worked. The creative and ad step could not be reached:
  Meta refuses ad creatives from an app in Development mode ("must be in public to create this ad"). To finish: switch the Meta app to Live, then re-run the `--go --assume-page-eligible` command and use a
  public image Meta can download (not placehold.co). The paused read-back is untested until then.
- **Google: not live-checked, but checked offline against Google's own definitions.** Setting up a Google Ads test account was blocked by Google's own account verification, before anything reached our code.
  Instead every request our Google code builds (and every GAQL query in the source) is compared with Google's published v25 API definitions: `tests/unit/google-schema.test.js`, and the Google test double now
  refuses any request Google would not understand. This already found a real bug: campaigns were created with `startDate`/`endDate`, which v25 no longer has (it is `startDateTime`/`endDateTime`). Fixed.
  It cannot know Google's business rules (budget minimums, policy review); only a real account can. When `GOOGLE_ADS_API_VERSION` changes, rebuild the definitions with
  `node scripts/build-google-schema.js <googleapis checkout> v26` (the first test fails until you do, and the next ones show what Google removed).
  Manager (MCC) accounts: now supported. When you connect a Google login that opens a manager account, the platform lists the client accounts under it (skipping sub-managers and cancelled accounts) and stores the manager's id on each client (`google_ad_accounts.login_customer_id`). That id is then sent as Google's `login-customer-id` header on every call for that client (sync, campaign creation, optimizer, intelligence, this script). Accounts opened directly send no such header. Run `npm run migrate` to add the column. Only the real run can confirm Google accepts it.

# Deploying AI-Market (Vercel + Railway)

The app has two parts that go to two places:

| Part | Where | Address (example) |
|---|---|---|
| Frontend (`frontend/`, Next.js) | Vercel | `https://app.yourdomain.com` |
| Backend (`backend/`, Node API) + MySQL database | Railway | `https://api.yourdomain.com` |

**Use two subdomains of the SAME domain** (`app.` and `api.`). Login is kept by a cookie that browsers only send between pages and an API on the same site, so two unrelated domains would log users out on every refresh.

Replace `yourdomain.com` everywhere below. Do the steps in order; each one needs something from the one before.

---

## 0. Accounts you need

1. **Domain** (any registrar: Namecheap, GoDaddy, Cloudflare...).
2. **GitHub**: this project pushed to a repository (Vercel and Railway both deploy from it).
3. **Railway** (railway.com): backend and database. The Hobby plan is enough to start.
4. **Vercel** (vercel.com): frontend. The free plan works.
5. **Cloudinary** (cloudinary.com, free tier is fine): stores uploaded and generated images and videos. Needed because the backend's own disk is wiped on every redeploy.
6. **Resend** (resend.com): sends verification and password-reset emails. The server refuses to start in production without a real email provider.
7. Your **AI keys**: Gemini and/or Anthropic (whichever `AI_PROVIDER` you choose).
8. Your existing **Meta app** and **Google Cloud OAuth client**.

---

## 1. Push the code to GitHub

From the project folder (the one that contains `backend` and `frontend`):

```
git init            # skip if it is already a repository
git add -A
git commit -m "Initial deploy"
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

`.env` files are not in the repository (they are ignored). Keep it that way.

---

## 2. Backend and database on Railway

1. Railway → **New Project** → **Deploy from GitHub repo** → pick the repository.
2. Open the new service → **Settings** → **Root Directory** = `backend`. Railway then finds `backend/Dockerfile` and `backend/railway.json` by itself. They install ffmpeg (needed for video), apply database migrations on every start, and use `/health` as the health check.
3. In the same project: **+ New** → **Database** → **MySQL**.
4. Backend service → **Variables**. Add the variables from the table in section 3. For the database, use Railway's references so you never copy a password:
   - `DB_HOST` = `${{MySQL.MYSQLHOST}}`
   - `DB_PORT` = `${{MySQL.MYSQLPORT}}`
   - `DB_NAME` = `${{MySQL.MYSQLDATABASE}}`
   - `DB_USER` = `${{MySQL.MYSQLUSER}}`
   - `DB_PASSWORD` = `${{MySQL.MYSQLPASSWORD}}`
   - `DB_SSL` = `false` (the database is reached over Railway's private network, which does not offer TLS; the app otherwise insists on an encrypted connection)
5. Backend service → **Settings → Networking → Generate Domain** first, to test (you get `something.up.railway.app`). Open `https://something.up.railway.app/health`. You should see `{"status":"ok","database":"current"}`.
6. Then **Custom Domain** → `api.yourdomain.com`. Railway shows a CNAME record; add it at your domain's DNS settings. Wait for the green tick.

Run **one** backend instance. (Migrations run at start; several instances starting at once would race.)

---

## 3. Backend variables

Generate the secrets on your own computer, once, and keep them somewhere safe:

```
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # run twice: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # run once: ENCRYPTION_KEY (exactly 64 hex characters)
```

**Do not simply replace `ENCRYPTION_KEY` after users connect accounts**: connected Meta, Google, social and store tokens are stored encrypted with it, and the server would no longer be able to read them (at start-up it says so loudly if that happens). To change the key safely, follow "Rotating the encryption key" below.

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` (the Dockerfile sets it too) |
| `APP_URL` | `https://api.yourdomain.com` |
| `CLIENT_URL` | `https://app.yourdomain.com` (exactly, no trailing slash; the API only accepts requests from this address) |
| `TRUST_PROXY` | `1` (Railway puts exactly one proxy in front; this makes rate limits see the real visitor) |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY` | the generated values |
| `DB_*`, `DB_SSL` | as in section 2 |
| `EMAIL_PROVIDER` | `resend` |
| `RESEND_API_KEY` | from Resend (verify your domain there first, so mail can be sent from it) |
| `EMAIL_FROM` | `AI Marketing <no-reply@yourdomain.com>` |
| `STORAGE_PROVIDER` | `cloudinary` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | from Cloudinary |
| `AI_PROVIDER` | `gemini` or `anthropic` |
| `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` | your key(s) |
| `IMAGE_PROVIDER`, `IMAGE_MODEL`, `TTS_PROVIDER` | as in `backend/.env.example` |
| `META_APP_ID`, `META_APP_SECRET` | from your Meta app |
| `META_REDIRECT_URI` | `https://api.yourdomain.com/api/v1/social-accounts/callback/meta` |
| `META_ADS_REDIRECT_URI` | `https://api.yourdomain.com/api/v1/meta-ads/callback` |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | optional: from your Shopify app (see "Shopify store connection" below); lets people connect a store so sales are reported to Meta |
| `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` | optional: from the Meta app's **Instagram** product (see section 5); lets people connect an Instagram account with no Facebook Page |
| `INSTAGRAM_REDIRECT_URI` | `https://api.yourdomain.com/api/v1/social-accounts/callback/instagram` |
| `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET` | from your Google Cloud OAuth client |
| `GOOGLE_ADS_REDIRECT_URI` | `https://api.yourdomain.com/api/v1/google-ads/callback` |
| `DEFAULT_PLAN_NAME` | `Pro` (or the plan new businesses should start on) |
| `PAYMENT_PROVIDER` | `none` until you set up Razorpay (checkout stays closed) |
| `BILLING_DEFAULT_MODE` | `off` until you decide to charge credits |
| `FAL_KEY` | only if you use AI video generation |

Optional: everything else in `backend/.env.example` has a safe default.

Changing a variable restarts the service automatically.

---

## 4. Frontend on Vercel

1. Vercel → **Add New → Project** → import the same repository.
2. **Root Directory** = `frontend`. Framework is detected as Next.js.
3. **Environment Variables** (these are read when the site is built; change one and you must redeploy):
   - `NEXT_PUBLIC_API_URL` = `https://api.yourdomain.com/api/v1`
4. Deploy. Then **Settings → Domains** → add `app.yourdomain.com` and create the DNS record Vercel shows.

### Testing without a domain (temporary)

For a test deployment you can skip the domain: the app lives on `https://<project>.vercel.app` and the API on `https://<service>.up.railway.app`. Those are different sites, so the frontend forwards its API calls to the backend itself, and the browser only ever talks to the Vercel address (this keeps the login cookie first-party).

**On Vercel** use these instead of the single variable above, then redeploy (both are read at build time):
- `NEXT_PUBLIC_API_URL` = `/api/v1`
- `API_PROXY_TARGET` = `https://<service>.up.railway.app` (the Railway domain from section 2, step 5)

**On Railway** set:
- `CLIENT_URL` = `https://<project>.vercel.app` (exactly, no trailing slash)
- `APP_URL` = `https://<service>.up.railway.app`
- `TRUST_PROXY` = `2` (two proxies now sit in front of the API: Vercel, then Railway; this makes rate limits see the real visitor and not Vercel)

Meta and Google redirect addresses stay on the Railway domain (section 5), exactly as with a custom domain.

Limits of this mode: Vercel gives each proxied request 120 seconds to start answering (a content batch is not affected: its request only creates the batch and answers at once, and a background worker makes the posts, so it keeps going whatever the proxy does; a worker that is stopped by a restart is picked up again by the scheduler within about a minute), and its documentation does not state a size limit for proxied uploads, so test large video uploads early. Images and videos should be on Cloudinary. Before selling, move to a custom domain: unset `API_PROXY_TARGET`, set `NEXT_PUBLIC_API_URL` to the real API address, and set `TRUST_PROXY=1`.

---

## 5. Tell Meta and Google the new addresses

The redirect addresses must be listed exactly, or connecting accounts fails.

- **Meta** (developers.facebook.com → your app → Facebook Login → Settings → *Valid OAuth Redirect URIs*): add both
  `https://api.yourdomain.com/api/v1/social-accounts/callback/meta` and `https://api.yourdomain.com/api/v1/meta-ads/callback`.
  Also add `yourdomain.com` under *App Domains*, and your Privacy Policy URL.
  **Switch the app to Live mode** (top bar). In Development mode Meta refuses to create ads, and only app testers can connect.
- **Instagram without a Facebook Page** (optional): in the same Meta app, **Add use case / product → Instagram**, then open
  *API setup with Instagram login*. Copy the **Instagram App ID** and **Instagram App Secret** into `INSTAGRAM_APP_ID` and
  `INSTAGRAM_APP_SECRET` on Railway, and under *Business login settings* add
  `https://api.yourdomain.com/api/v1/social-accounts/callback/instagram` as a valid OAuth redirect URI. Only Instagram **Business or
  Creator** accounts can connect this way. While the app has no Advanced Access, only people with a role on the app (admin,
  developer, tester) can connect; Instagram logins are renewed automatically every ~60 days.
- **Google** (console.cloud.google.com → APIs & Services → Credentials → your OAuth client): add
  `https://api.yourdomain.com/api/v1/google-ads/callback` under *Authorized redirect URIs*.
  OAuth consent screen: set the publishing status to **In production** (in Testing, only listed test users can sign in and tokens expire after 7 days).
  The Google Ads API must be enabled on that same Cloud project.

---

## 6. Check it works

1. `https://api.yourdomain.com/health` → `{"status":"ok","database":"current"}`.
2. Open `https://app.yourdomain.com`, create an account, and confirm the verification email arrives.
3. Sign in, **refresh the page**: you must stay signed in. (If you are logged out on refresh, the app and API are not on the same site, or `CLIENT_URL` is not exactly the app's address.)
4. Upload an image on the content page: it should appear (it is stored on Cloudinary).
5. Connect Meta and Google from Settings.
6. Railway → backend → **Deployments → View logs**: you should see `Server running on port ... [production]` and the scheduler lines.

---

## If something goes wrong

**"Application failed to respond"** means the backend never started listening. Open the backend service → **Deployments** → the latest deployment → **Deploy Logs** and read the first lines:
- `[db] connecting: host=... port=...` shows which database settings the app received. `host=(not set)` or a value that still contains `${{` means the `DB_*` variables are missing or the reference names the wrong service. Use your MySQL service's real name.
- `[db] attempt N/20 failed: ...` gives the real reason the database could not be reached. It retries for about a minute first, because the database and the backend start at the same time.
- `Unable to start server: Error: EMAIL_PROVIDER=console cannot be used in production` → set `EMAIL_PROVIDER=resend` and `RESEND_API_KEY`.
- `Server running on port 5050 [production]` but the page still fails → the Networking target port and the `PORT` variable do not match; both must be `5050`.

## 7. Updating later

Push to GitHub; both Vercel and Railway redeploy by themselves. New database migrations are applied automatically when the backend starts. If a migration fails, the new release does not go live and the previous one keeps running.

## 8. Before you take real payments or real ad spend

- Google Ads campaign creation has only been checked offline against Google's published definitions, not against a live account. Create the first campaign as a trial and check it in Google Ads (everything the platform creates starts PAUSED).
- Meta's creative and ad step needs the Meta app in **Live** mode (section 5).
- Back up the database: Railway MySQL → **Backups** (turn on a schedule).

## Shopify store connection (optional)

Lets a business connect a Shopify store; each new order is reported to Meta (Conversions API) with scrambled customer details.

1. In the Shopify **Dev Dashboard** (dev.shopify.com) create an app. Under its configuration set:
   - **App URL**: your frontend address.
   - **Allowed redirection URL**: `https://<your-backend>/api/v1/stores/callback/shopify` (must match `APP_URL` exactly).
   - **Scopes**: `read_orders`.
2. Copy the **Client ID** and **Client secret** into `SHOPIFY_CLIENT_ID` / `SHOPIFY_CLIENT_SECRET` on Railway and redeploy. The "Connect Shopify" box appears under Settings → Connected accounts → Online store.
3. **Customer details.** Orders only carry the customer's name, email, phone and address once Shopify has approved *protected customer data* for the app (Dev Dashboard → API access requests). A custom app used on stores you control has it automatically; a public app needs Shopify's review. Without it, sales are still reported (amount, currency, order id, browser details), just with weaker matching.
4. The app registers its own webhooks (`orders/create`, `orders/cancelled`, `app/uninstalled`) at `https://<your-backend>/api/v1/stores/webhooks/shopify` when a store is connected. If you later list the app in the Shopify App Store, also point the three mandatory compliance webhooks at that same address.
5. Run the database migration (`npm run migrate`) before deploying: it adds the `store_connections` and `store_orders` tables.
6. Check it worked: place a test order, then in Meta Events Manager → Test events (set `META_CAPI_TEST_EVENT_CODE`) the Purchase should appear. Remove the code afterwards.

### Reporting the same sales to Google Ads

No extra keys: it uses the Google Ads account already connected under Ads → Manage.

1. Run the database migration (`npm run migrate`): it adds the Google columns to `store_connections` and `store_orders`.
2. In Settings → Connected accounts → Online store, the workspace **owner** presses **Set up Google reporting** on the store. This creates one conversion action named "AI Marketing - Store purchases" (type: import from clicks, category: purchase) in the Google Ads account and links the store to it. It is created as a **secondary** conversion, so it cannot double-count with the shop's own Google tag; tick "Let Google bid on these sales" only if the website does not already report purchases to Google.
3. Only orders that carry a Google ad click (a `gclid`, `wbraid` or `gbraid` in the page the shopper landed on) can be credited to an ad, so only those are uploaded. Google accepts clicks up to 90 days old.
4. If the Google Ads account's conversion tracking is owned by a manager account, setup is refused with an explanation (the conversion action must be created in the owning account).
5. Customer details (hashed email/phone) are attached when the account has enhanced conversions turned on; if not, the sale is still counted without them.

### Consent and what is shared (migration 171)

- Reporting to Meta and to Google is **off** for every store until the workspace owner or an editor turns it on, one platform at a time, after reading what is sent and ticking a confirmation. The server refuses to turn it on without that confirmation, and records who confirmed and when.
- **Migration 171 switches every existing store connection to off** (there is no confirmation on record for them). After deploying, each store's owner must turn reporting back on. Orders that arrive while a platform is off are not reported afterwards, and nothing about the shopper is kept for a platform that is off.
- The wording (Settings → Online store, and section 2a of the privacy policy page) lists what each platform receives, how long it is kept (personal details erased 30 days after reporting, at once if switched off or on a shopper's erase request) and that the business must have a lawful basis and any consent required. **Have a privacy professional review this wording and your lawful basis before relying on it**, and check it against what Shopify's app review expects.

## Plan limits (migration 171)

- Seats, ad accounts, workspaces and product-import size are now enforced from the plan (`creditPrices.json` / the `plans.limits` column), **only for a business whose billing mode is `enforce`**. In `off` or `shadow` mode nothing is limited. A plan that does not state a limit is unlimited.
- Seats: a waiting invitation holds a seat; the count is checked again when the invitation is accepted. Ad accounts: Meta and Google count together; connecting adds as many as the plan allows and says which were left out. Workspaces: the number a person may own is the largest workspaces allowance among the businesses they already own; a first workspace is always allowed.
- `productImport` per plan (5 / 5 / 10 / 15 / 20 for trial / starter / growth / pro / agency) is provisional and capped at 20; change it in the Plans table, not in code.

## Rotating the encryption key (if it leaks, or on a schedule)

Stored tokens are written as `v2:<key id>:…` and name the key that wrote them; values written before this change have no key named and are still read. The server keeps a key ring: `ENCRYPTION_KEY` (everything new is written with it) and `ENCRYPTION_PREVIOUS_KEYS` (older keys, comma-separated, only for reading).

1. Make a new key: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. **Keep the old key** until step 5.
2. On Railway set `ENCRYPTION_KEY` to the **new** key and `ENCRYPTION_PREVIOUS_KEYS` to the **old** key (for the web service *and* any worker). Redeploy. Nothing breaks: old values still read; new ones use the new key. A wrong or malformed key list stops the server from starting with a message saying which entry.
3. Look first: `node scripts/rotate-encryption-key.js` (a dry run: how many values sit on which key, and any it cannot read).
4. Re-encrypt: `node scripts/rotate-encryption-key.js --apply`. Each value is checked to read back before it is written, a token refreshed while it runs is never overwritten, and it is safe to run again. It exits non-zero and says "NOT done" if anything could not be read or changed.
5. When it says **Done**, remove the old key from `ENCRYPTION_PREVIOUS_KEYS` and redeploy. (If the old key leaked, also reconnect or revoke the provider tokens that were stored under it: re-encrypting does not make a token the leaker already copied stop working.)

A new table that stores encrypted values must be added to `backend/src/config/encryptedColumns.js`; a test fails if a token column is missing there.

## The Admin panel: first-time setup

1. Run `npm run migrate` in `backend` (migrations 179 to 187) and restart the web service and any worker. They only add tables and columns: no price, balance or payment changes. On the first start the current prices are copied into the price history and every paid term is recorded as it stands.
2. Create the first Super Admin. Sign up in the app with that email address and verify it, set `ADMIN_SUPER_EMAIL` on the server to the same address, and run `npm run admin -- bootstrap`. The account needs a password (an account made with an outside sign-in sets one through "Forgot password"). It refuses if somebody else is Super Admin already; run again for the same person it changes nothing. This person is the **primary owner**: no other administrator, Super Admins included, can change, suspend or remove them or reset their two-factor sign-in. If the panel says no primary owner is set, run `npm run admin -- set-owner <email> --reason "why"` once. Remove the variable afterwards; nothing else reads it.
3. Open `/admin`, set up two-factor sign-in and **save the recovery codes**. Invite anyone else from Administrators.
4. Open **Checks**. Fix what is marked as a problem, and confirm or change the starting prices.
5. In AI Provider & Cost, enter each provider's prices and the dollar-to-rupee rate, then "Fill in costs".

**What changed on the server.** Prices, credit packs, credit rules, free access and credit corrections are changed in the panel only. `npm run prices` and the `price`, `plan-price`, `pack-price`, `comp`, `revoke-comp`, `grant` and `debit` commands of `billing-admin.js` change nothing any more and say where to go. `src/config/creditPrices.json` is only what a new installation starts with. `TOPUP_VALID_DAYS` is only the first value of that rule, and `AI_RATE_CARD_PATH` is no longer read.

**Links between tables (migration 186).** The database now refuses a credit, invoice, paid term or administrator record that names something which does not exist. The migration changes no row. If some old rows do not fit, it says `NOT added` and names the link; the Checks page keeps showing it, and after the rows are put right `npm run db:links` adds it. Money, credit, usage and audit records are deliberately not linked to the business, so that they outlive a deleted one.

**Roles.** The six roles and what each may do are in `backend/src/config/adminRoles.js`; changing them needs a code change and a restart. Everything asks `src/services/admin/roles.service.js`, so that roles made in the panel can be added later without touching the routes. Managing administrators always stays with Super Admin.

**AI costs are estimates.** They are the usage of each call times the prices entered in the panel. What a provider billed is entered on the Invoices tab, is shown next to the estimate and is never mixed into it. "Fill in costs" saves only with the prices that were checked: if a price or the exchange rate changed in between, nothing is saved and it asks to check again. One recalculation runs at a time.

**How many AI calls one click makes.** Counted at the last step before the network by `tests/integration/ai-call-count.test.js`, which fails if a click becomes more expensive. "Most" is when nothing the AI makes is good enough and it improves as often as it may.

| Click | Usual | Most |
| --- | --- | --- |
| Hooks, ad copy | 1 text | 1 text |
| Captions | 2 text | 6 text |
| Picture (Creative Studio, 3 to choose from) | 3 pictures, 3 checks | the same |
| Picture (one asked for, or regenerate) | 1 picture, 1 check | the same; 3 and 3 for a batch post's picture |
| One post of a batch | 1 picture, 5 text and checks | 3 pictures, 14 text and checks |
| Carousel, 5 slides with their own pictures | 5 pictures, 8 text and checks | 5 pictures, 12 text and checks |

A batch also makes 1 to 4 calls for its plan. A before/after slide takes two pictures. An unreadable answer is asked for once more, and a slide picture that fails is tried once more. The same request cannot run twice at the same moment (`OPERATION_IN_PROGRESS`), and the provider libraries do not repeat a request by themselves.

**Settings that limit AI spending** (environment variables): `SYSTEM_AI_DAILY_CAP` is the most calls the automatic jobs may make per business per day; **it is not set by default, which means no limit: set it, for example to 100**. `QUALITY_MAX_IMPROVE_ROUNDS` (default 2) is how often weak work is improved; 1 or 0 lowers the "most" column, at the price of quality. Also set a monthly budget with the provider itself.

**Logs.** SQL is printed in no environment unless `DB_LOG=true`, because it contains names, email addresses and captions. Leave `DB_LOG` and `AI_DEBUG_CAPTURE` off on a live server, and set `NODE_ENV=production`.

**Files to delete by hand.** Copying an update over the code never removes a file. These belong to earlier versions, nothing uses them, and no script, migration or start command needs them: `backend/src/services/priceSync.service.js`, `backend/src/config/aiRateCard.json`, `backend/src/middlewares/requirePlatformAdmin.middleware.js`, `frontend/src/components/admin/ComingLater.js`. **Keep** `backend/src/config/creditPrices.json` (migration 138 reads it when a database is created) and `backend/src/worker.js` (the optional separate process for background jobs).

**One AI price per model and day (migration 187).** A second price for the same model and start date, or a second dollar rate for the same date, is refused: withdraw the first one, then add the new one. Prices entered twice before this update are kept, and the newest still counts.

**Who sees personal details.** Every admin role except Analyst (`customers.pii.view` in `backend/src/config/adminRoles.js`). An analyst sees businesses, plans, credits, payments and counts, without names, email addresses, sign-in details or the team's notes.

**Uploaded reference photos are private.** Photos uploaded to guide a picture (product, model, style, layout) are kept in `backend/private-uploads/` or, on Cloudinary, as authenticated pictures, and are shown only through signed links that last an hour. When the server starts it moves the photos saved earlier and corrects the rows that name them; the log line is `reference_photos_secured`, and the Checks page says if any are left. Deleting a picture or carousel also deletes the photos uploaded for it, unless another picture still uses them; if the storage refuses, the log line is `reference_photo_not_deleted`. With `STORAGE_PROVIDER=local`, `private-uploads/` must be on a permanent disk and in your backups, like `uploads/`: **check this before starting the new version**.

**Action costs are charged per request.** One request takes the action's cost once, however many pictures it makes: a carousel costs the same with few slides or many. In a content batch each post is its own request. **Limitation:** charging per picture (or any other unit) is not built yet, so the panel does not offer it and the server refuses it (`VALIDATION_ERROR`) instead of storing a unit that would not be charged. It waits for decisions on the price, what counts as a picture, a minimum, and pictures that fail. A paid term that was bought per request will keep that cost per request until it ends, also after per-picture charging exists.

**Refunds and renewals.** Refunding the newest purchase ends that purchase only: if it was an early renewal, the term before it goes on to its own last day. Refunding the running term while a later renewal is already paid does **not** move the renewal: its dates stay, so the refunded days are still given, and the ledger check warns (`refunded_time_left`) so that a person decides.

**Going back deletes administrator records, so back up the database first.** Take a full backup (`mysqldump --single-transaction --routines -h HOST -u USER -p DATABASE > before-rollback.sql`) and check that the file is complete. Stop the server, run `npm run migrate:undo` once for each migration from 187 down to 179 **with this version's code still in place**, and only then put the previous code back.

- An undo that would delete something **stops, changes nothing and says what would be lost**, until you set `CONFIRM_DATABASE_BACKUP=yes` in the environment or in `backend/.env`. Remove it afterwards. It is never set by the app.
- **Deleted for good:** administrators with their roles, two-factor sign-in and invitations; the primary owner mark; provider invoices and the saved cost of each AI call; suspensions, so suspended people and businesses are open again.
- **Kept** once anything has been published, bought or logged (the output says `kept`): price history, the audit log and the terms of each purchase, so that a cancelled price cannot come back if you update again.
- Prices and plans already published stay in force. Pictures made from an uploaded reference photo stay but cannot be regenerated. If a plan's monthly credits were changed in the current month, the old code refuses credit checks for the businesses on it until the 1st (a fault in that version).
- Only restoring the backup brings back what was deleted. After updating again, create the first Super Admin again (step 2).

## Turning billing on (a checklist; nothing here is switched on by default)

Defaults are safe: `BILLING_DEFAULT_MODE=off` (no credits are charged) and `PAYMENT_PROVIDER=none` (no checkout). Leaving them is fine for free testing; for real charging, in this order:

1. Set `BILLING_DEFAULT_MODE=shadow`. Credits are counted and shown, nobody is charged or blocked, and usage data builds up.
2. Let it run, then read the Month and By action tabs in AI Provider & Cost, and compare with the provider invoices on the Invoices tab.
3. Set the plan, pack and action prices in the Admin panel, or confirm them as they are on the Checks page.
4. The Checks page (or `node scripts/billing-admin.js preflight`) must show nothing to fix. Set the Razorpay keys and `PAYMENT_PROVIDER=razorpay`; in Razorpay **test mode** run a checkout, the webhook settlement, invoice issuance, a late capture and `node scripts/billing-admin.js reconcile`. Then check the records on the Checks page (or `node scripts/billing-admin.js audit`).
5. `node scripts/billing-admin.js enforce-ready <orgId>` then `rollout enforce <orgId>` for ONE test workspace; check nothing is wrongly locked out. Move others gradually with `rollout enforce <ids>` (`rollout-status` shows the split). Only then set `BILLING_DEFAULT_MODE=enforce` for new businesses. Plan limits (seats, ad accounts, workspaces) apply only to businesses in `enforce`.

## Final audit fixes (migrations 172, 173, 174)

Run `npm run migrate` (backend) before deploying. Then:

- **172 – orders stranded by consent.** Orders that were still waiting when reporting was switched off (or the store disconnected) are closed as "skipped" and their personal details erased at once. It never touches a platform that is on. A job also does this hourly from now on, and closes any order too old to send (Meta 8 days, Google 91 days). Switching a platform off erases details immediately when both platforms are off.
- **173 – batch video link.** A batch Reel that is still being made is now tied to its day (`content_batch_items.pending_video_id`). When the video finishes it is attached by itself (on opening the batch, on scheduling, or by the scheduler every minute); if it fails the day says so and nothing is charged.
- **174 – business time zone.** Adds `organizations.timezone`; single-time-zone countries (India, Sri Lanka, Bangladesh, Pakistan, Nepal, Singapore, Japan, UAE, UK) are filled in. New workspaces get the browser's zone. For others the zone is taken, in order, from: the business setting, the connected Meta ad account, the connected Google Ads account, a single-zone country. If none is known, "Approve & schedule" refuses with `TIMEZONE_REQUIRED` and points to **Settings → Workspace → Edit details**. Auto-schedule no longer uses the server's clock.
- **Approve & schedule now approves.** Scheduling a batch day creates posts that are already approved, so they publish at the planned time without a second step. A post whose text failed the quality check, or needs review, is skipped and must be approved on its own.
- **A day whose time has already passed is not sent late.** Because scheduling approves the post, a past time would publish at once; "Approve & schedule" skips such a day and says why (change its date, then schedule it), and scheduling a single day for a past time is refused (`SCHEDULE_IN_PAST`).
- **One batch per workspace** is now enforced under a database lock, so two simultaneous requests cannot both start one.
- **Facebook "did it post?" check.** A post with no text, an ambiguous match, or a window that could not be fully read is left as "unknown" for a person to resolve; it is no longer guessed.
- **Shopify app file.** `shopify/shopify.app.toml` is a template. Put the real Client ID and your real URLs in it, then run, with the server's own environment variables set:
  `node backend/scripts/check-shopify-config.js` (exit code 1 = something to fix; it compares the file with `APP_URL` / `SHOPIFY_CLIENT_ID` and the required webhook topics). Do not deploy the Shopify app until it passes.
- **Distribution archives:** send the code without the `.git` folder and without any `.env` file.

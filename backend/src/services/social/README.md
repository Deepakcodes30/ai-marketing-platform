# Social platforms: how connecting and posting are organised

Two small registries keep every platform in one place. The rest of the app (publishing, the inbox, follower counts, post results,
the Social Accounts screen) asks them and never names a platform.

| Registry | Folder | Answers |
|---|---|---|
| **Connectors** | `connectors/` | "How can a person connect accounts?" One card on the screen per connector. |
| **Platform adapters** | `platforms/` | "What can the app do with a connected account?" (publish, count followers, read the inbox ...) |

Today: connectors `meta` (Facebook Pages, plus any Instagram linked to a Page) and `instagram` (an Instagram Business/Creator account
directly, no Facebook Page); adapters `facebook` and `instagram`.

An account row stores `platform` (which adapter) and `connection_method` (which login made it). `graphBase.js` uses the connection
method to pick the API host: a directly connected Instagram account talks to `graph.instagram.com`, everything else to
`graph.facebook.com`.

## Adding a platform (TikTok, LinkedIn, YouTube ...)

1. **Keys.** Add the platform's client id, secret and redirect address to `config/env.js` and `.env.example`
   (redirect address: `https://<api>/api/v1/social-accounts/callback/<connector id>`).
2. **Connector** `connectors/<id>.connector.js`: `id`, `label`, `description`, `requirements`, `platforms`, `connectionMethod`,
   `isConfigured()`, `authUrl(state)`, `exchange({ code })` returning `{ accounts: [...], notices: [...] }`, and `refresh()` if the login
   expires. Register it in `connectors/index.js`. The screen shows its card automatically.
3. **Adapter** `platforms/<platform>.js`: `platform`, `label`, `capabilities`, `publish(post, account, token, hooks)` (call `hooks.beforeFinalStep` just before the call that makes the post public) and, advised, `findPublished(post, account, token)`,
   `fetchFollowers(account, token)`, and optionally `requiresMedia`, `syncInbox`, `sendReply`, `fetchPosts`, `fetchInsights`,
   `isRevokedTokenError`. Register it in `platforms/index.js`. A capability left `false` is skipped quietly by the background jobs.
4. **Nothing else** needs a schema change: `platform` is plain text. Captions already know LinkedIn, TikTok and YouTube.
5. **Tests**: copy the stand-in "tiktok" block in `tests/integration/social-providers.test.js`.

Approvals outside our code take the longest, so start them early: TikTok keeps posts private until its app is audited; LinkedIn
needs product approval for company-page posting; YouTube uploads from an unaudited project are private.

## What needs Meta's approval

Instagram Login needs the **Instagram** product added to the Meta app (Instagram → API setup with Instagram login). That gives a
separate Instagram App ID and secret (`INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`) and a place to list the redirect address. Until the
app has Advanced Access, only people with a role on the app (admins, developers, testers) can connect.

# AI Marketing Platform — Backend (Phase 0, Step 2: Authentication)

## Setup

```bash
npm install
cp .env.example .env      # fill in real DB credentials and JWT secrets
```

Create the database (matching `DB_NAME` in `.env`), then run migrations:

```bash
npx sequelize-cli db:migrate
```

Start the server:

```bash
npm run dev     # auto-restarts on file changes
# or
npm start
```

Health check: `GET /health`

## What's implemented

- Signup, login, logout
- Forgot password / reset password (token emailed, hashed in DB, expires)
- Email verification (token emailed, hashed in DB, expires) + resend
- Session management via rotating refresh tokens stored in `refresh_tokens`
  (supports multi-device sessions and revocation on password change)
- `authenticate` middleware for protected routes
- User profile: view, update name, change password

## Not yet implemented (by design — later steps)

- Google / Apple / Microsoft login — the `User` model already has
  `authProvider` and a nullable `passwordHash` so these can be added as new
  values/rows without a schema change.
- Real email delivery — `EMAIL_PROVIDER=console` just logs the email to the
  server console. Swap in a real provider inside
  `src/services/email.service.js`; nothing else in the app needs to change.
- Organization/brand-level roles — this step covers user-level identity only.
  Multi-tenant membership & roles are a later Phase 0 step.

## API Reference

All responses use the envelope: `{ success, data, error, meta }`.

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/v1/auth/signup` | – | Create an account, sends verification email |
| POST | `/api/v1/auth/login` | – | Returns `accessToken`, sets `refreshToken` cookie |
| POST | `/api/v1/auth/logout` | – | Revokes the current refresh token |
| POST | `/api/v1/auth/refresh-token` | – | Rotates refresh token, returns new `accessToken` |
| POST | `/api/v1/auth/verify-email` | – | Body: `{ token }` |
| POST | `/api/v1/auth/resend-verification` | – | Body: `{ email }` |
| POST | `/api/v1/auth/forgot-password` | – | Body: `{ email }` |
| POST | `/api/v1/auth/reset-password` | – | Body: `{ token, newPassword }` |
| GET | `/api/v1/users/me` | ✅ | Current user profile |
| PATCH | `/api/v1/users/me` | ✅ | Update `name` |
| PATCH | `/api/v1/users/me/password` | ✅ | Body: `{ currentPassword, newPassword }` |

`accessToken` goes in the `Authorization: Bearer <token>` header. The
`refreshToken` is an httpOnly cookie, scoped to `/api/v1/auth`, so the
frontend never touches it directly — the browser sends it automatically.

# AUDIT: Centrix SafePass @ 29acbaf

Audited: 2026-11-30 · Scope: `SafePass-Mobile` (Expo client), `SafePass-Mobile/backend` (Express + MongoDB), `SafePass-Mobile/arduino` (ESP32 firmware), GitHub repo settings.
**Keep this file out of the public repo.** It describes working attacks.

**Verdict.** The app code has several good security controls, but the **public GitHub repo has leaked production-grade secrets**: the MongoDB Atlas connection string with password and the `JWT_SECRET` in git history, plus a 64-character device key and Wi-Fi password in the firmware file today. If any of those are still in use, someone could read or change the database, log in as any user (including admin), or fake NFC taps. **Rotating them is an emergency, today.** Everything else can be fixed with normal code changes.

## What I mechanically verified (not eyeballed)

| Check | Command / method | Result |
|---|---|---|
| Repo visibility | `gh api repos/RafaelYap/Centrix_SafePass` | **public** (the `pogiko1345` copy is public too) |
| Secrets in history | `git log --all` for `.env` files + MongoDB URIs with passwords | `backend/.env` committed in 37f6f8a, 410a632, a5fa17e (holds `MONGODB_URI`, `JWT_SECRET`); Mongo credentials also in `backend/backend.out.log` @ 2c34069 |
| Secrets in current tree | `git grep` for key patterns + literal assignments | Firmware `.ino:21-25`: Wi-Fi name and password, 64-char `DEVICE_KEY` (all real-looking, not placeholders) |
| Dependency audit | `npm audit --json` in client and backend | Backend: **2 critical, 4 high**, 3 moderate. Client: 3 critical, 17 high (mostly dev/build tooling) |
| Route inventory | Script listing all 109 server.js routes and 20 router routes, flagging routes without auth | 20 open routes in server.js; each reviewed (login, OTP, register, health, device-key routes) |
| Mongoose filter behavior | `User.findOne({ email: undefined })` cast check | Becomes `{}`, which **matches any user** (confirms H1) |
| Tests | `npm test` (backend), `node --test scripts/tests/*.test.cjs` | Backend 11/11 pass, client 44/44 pass |
| GitHub protections | `gh api …/branches/main/protection`, `…/rulesets`, `security_and_analysis` | No CI workflows, `main` unprotected, 0 rulesets, Dependabot + secret scanning + push protection **all disabled** |

Not verified: whether the leaked values are still the live production values. I didn't test them and won't. Treat them as live until rotated.

## Findings — severity ranked

### CRITICAL

**C1 — Production database password and JWT secret are in the public git history.**
`SafePass-Mobile/backend/.env` (commits 410a632, a5fa17e; deleted in 59e2ffe) and `backend/backend.out.log` (2c34069). Deleting a file doesn't remove it from history: anyone can `git checkout a5fa17e`.
**Impact:** with the Atlas URI, full read/write of every user, visitor, attendance and ID record. With `JWT_SECRET`, an attacker can mint a valid token for any user ID, admin included, and the API accepts it (`middleware/authMiddleware.js:45`).
**Fix:** (1) in Atlas, change that database user's password (or create a new user and delete the old one) and tighten **Network Access** so it doesn't allow 0.0.0.0/0. (2) Generate a new `JWT_SECRET` on Render (this logs everyone out). (3) Update both in Render's environment settings. Rotation is the actual fix. Purging history (`git filter-repo`, then a force push) is good cleanup but can't reach forks and existing clones.

**C2 — The firmware ships a real device key and Wi-Fi password in a public file.**
`SafePass-Mobile/arduino/safepass_esp32_mfrc522/safepass_esp32_mfrc522.ino:21-25`.
**Impact:** if `DEVICE_KEY` equals production's `ARDUINO_DEVICE_KEY`, anyone can call `POST /api/device/location-tap` and `POST /api/nfc/office-tap` as a trusted checkpoint (`server.js:2526`, `server.js:2547`), faking check-ins and visitor locations in the security logs. The Wi-Fi password exposes the network the readers sit on.
**Fix:** rotate `ARDUINO_DEVICE_KEY` on Render and reflash the readers. Move the Wi-Fi credentials and key into a `secrets.h` that `.gitignore` excludes, and commit a `secrets.example.h` with placeholders. Change the Wi-Fi password if it's a real campus network.

### HIGH

**H1 — Apple sign-in can log an attacker in as the first account in the database.**
`backend/controllers/authController.js:404`: `User.findOne({ email: verifiedAppleData.email })`. If the Apple token has no `email` claim (possible when the email scope isn't requested), Mongoose turns the filter into `{}` (verified above) and returns the first user, often the seeded admin. The code then links that account to the attacker's Apple ID. Apple sign-in also auto-creates and auto-links accounts by email, while Google and Facebook (`authController.js:136`) sensibly require an account that was linked beforehand.
**Exposure:** only live when `APPLE_CLIENT_ID` is set, which adding Sign in with Apple for iOS review would do. *Update during the fix:* Apple token checks always failed (`ERR_CRYPTO_INVALID_JWK`, Buffer JWK fields), so this wasn't exploitable yet. Fixing that bug alone would have opened it.
**Status:** fixed on branch `fix/audit-auth-hardening` together with H2, M1 and M3 (not yet deployed).
**Fix:** reject tokens without a verified `email`, look up by `appleId` only, and follow the same must-be-linked policy as Google/Facebook. Add a test for a token with no email.

**H2 — Brute-force limits can be bypassed, and login has no account lockout.**
`backend/utils/securityUtils.js:46` builds the rate-limit key from the `X-Forwarded-For` header, which the client controls, and the limiter is an in-memory `Map` (`:4`) that empties on every restart. Login (`server.js:6327`) has no per-account failed-attempt counter (`models/User.js` has none).
**Impact:** sending a different fake IP with each request gives unlimited password guesses against any email, admins included. Password-reset and registration OTPs are protected by their own 5-attempt caps (see Strengths); passwords aren't.
**Fix:** `app.set("trust proxy", 1)` (Render runs one proxy hop), build the key from `req.ip`, and add a per-account failed-login counter with a temporary lock.

**H3 — Known-vulnerable packages on the public API.**
Backend: `mongoose` 7.8.11 (critical advisories), `nodemailer` (HIGH: SMTP credential disclosure / DoS; fix is a major upgrade to 10.x), `body-parser` (DoS via request body), `follow-redirects` (credential header leak). Client: mostly build tools (`webpack-dev-server`, `@expo/cli`); those affect developer machines, not users.
Note: the mongoose `sanitizeFilter` and `proxy-addr` advisories aren't directly exploitable here (the app uses neither feature), but they're still worth upgrading.
**Fix:** `npm audit fix` in `backend/` for the non-breaking upgrades, then upgrade `nodemailer` deliberately and test email sending.

**H4 — No guardrails on a public repo (the root cause of C1 and C2).**
No `.github/workflows`, `main` unprotected, and Dependabot alerts, Dependabot security updates, secret scanning and push protection all disabled. All of these are free for public repos.
**Fix:** turn on all four in **Settings → Code security** (push protection would have blocked C1/C2), and add a minimal CI workflow that runs both test suites and `npm audit --audit-level=high` on every PR.

### MEDIUM

**M1 — Any logged-in user can submit NFC office taps for any visitor.**
`server.js:2547-2559`: without the device key, `officeTapAccessMiddleware` accepts any logged-in user, visitors included (who can self-register). `server.js:4173` takes `visitorId` straight from the body (`{ _id: req.body.visitorId }`), which also accepts query operators like `{"$ne": null}`.
**Impact:** a visitor account can move other visitors' locations and write fake entry/exit records.
**Fix:** require the security or admin role on the user path, and coerce/validate `visitorId` as an ObjectId string.

**M2 — Deactivated accounts keep working until their token expires.**
`middleware/authMiddleware.js:45-55` checks that the user exists, but not `status` or `isActive`. Login blocks inactive users (`server.js` login handler); existing tokens (7-day default) keep working.
**Fix:** reject `status` of `inactive`/`suspended` or `isActive === false` in the middleware.

**M3 — Any logged-in user can send email as the academy.**
`server.js:9168` `POST /api/emails/send-approval` only requires login. `to`, the name, and the text fields come from the request body.
**Impact:** phishing sent from the academy's real mail account.
**Fix:** require staff/admin roles and load the recipient from the visitor record, not the request.

**M4 — The firmware doesn't check the server's TLS certificate.**
`.ino:223` `client.setInsecure()`: anyone on the same network can intercept the reader's traffic and read the device key.
**Fix:** pin the root CA certificate for the Render host with `client.setCACert(...)`.

**M5 — The web session token lives in `localStorage`.**
`utils/ApiService.js:215` (web branch, via `utils/webStorage.js`), with a remembered session of up to 7 days. Any XSS bug would let an attacker steal the token. Native builds correctly use SecureStore.
**Fix (longer-term):** an httpOnly, SameSite cookie for web sessions. In the meantime, keep the web session short.

**M6 — Tests don't cover the riskiest paths.**
No test mentions office-tap, location-tap or Apple login (`grep` over `backend/tests` and `scripts/tests` returned nothing).
**Fix:** add an auth-matrix test per sensitive route (no token → 401, visitor → 403, correct role → 200), and a regression test for each fix above.

### LOW

- **L1:** `server.js:14840` returns `err.message` to clients on 500 errors, which can leak internal details. Return a generic message and log the real one.
- **L2:** device-key comparisons (`server.js:2537`, `2551`) aren't constant-time. Use `crypto.timingSafeEqual`.
- **L3:** registration and password-reset OTPs use `Math.random()` (`server.js:2768`, `2813`). The 5-attempt cap limits the risk. Switch to `crypto.randomInt` as `server.js:8917` already does.
- **L4:** dead but dangerous code: `routes/visitorRoutes.js` isn't mounted but contains approve/reject handlers with no auth, and `GET /api/auth/debug-otp/:phone` (`server.js:9143`) is disabled by a hardcoded `false` (`server.js:62`). Delete both so nobody re-enables them by accident.
- **L5:** the security role can overwrite any visitor field (`server.js:10149` spreads `req.body`). Allowlist the editable fields.

## Strengths (verified)

- `JWT_SECRET` is required, with no weak fallback (`controllers/authController.js:6-13`, `webauthnController.js:11-12`).
- Password-reset and registration OTPs are stored as SHA-256 hashes, expire, and lock after 5 wrong tries per account (`server.js:2767-2815`, `models/User.js:112`, `server.js:7125`).
- Google and Facebook login verify tokens on the server (audience, issuer, `email_verified`, `debug_token` app ID) and only sign in pre-linked accounts (`authController.js:121-140`, `:196-210`).
- The CORS allowlist blocks unknown origins, and the private-network dev allowance is off in production (`server.js` corsOptions).
- Request bodies have size limits, and parse/size errors return clean 4xx responses (`server.js:1264-1278`, `14826-14838`).
- `location-tap` fails closed (503) when no device key is configured (`server.js:2526-2535`).
- Search regexes escape user input (`server.js:4499`, `6049`).
- The native app stores tokens in SecureStore, not AsyncStorage (`utils/ApiService.js` `setSensitiveItem`).
- Admin and staff routes are gated by prefix (`server.js:1545-1546`).
- Both test suites are green: 11/11 backend, 44/44 client.

## Recommended remediation order

1. **Today (no code):** rotate the Atlas password and network allowlist, `JWT_SECRET` and `ARDUINO_DEVICE_KEY` (C1, C2). Change the Wi-Fi password. Turn on secret scanning, push protection, Dependabot alerts and Dependabot security updates (H4).
2. **Small code fixes, one PR each:** H2 (trust proxy + login lockout), H1 (Apple email guard), M1 (office-tap roles), M3 (email endpoint roles), M2 (inactive users), then the LOW items. Each with a regression test (M6).
3. **Dependencies:** `npm audit fix` in `backend/`, then the `nodemailer` major upgrade with an email-sending test (H3).
4. **Process:** move firmware secrets into a gitignored header and pin the TLS CA (C2, M4). Add CI and branch protection on `main` (H4). Optionally purge the history.
5. **Later:** web sessions in httpOnly cookies (M5).

---
name: login
description: Login facts: env base URL rule, creds order, login selectors, post-auth anchors for the headless cred fail-fast, session reset, SSO. Not for the Chrome path (never signs in or out) or for any account value.
last_verified: prophecy-frontend@30613fb16f 2026-11-26
---
# Login flow

Ground truth: `e2e-tests/pageObjects/loginSignup/login.ts`. Re-read it if anything below
looks stale.

## URL

The base URL is the run's resolved env (SKILL.md "Defaults"): the ticket's `https://<host>.prophecy.io`
base, else the Jenkins `ENV_URL` param, else `https://staging.cloud.prophecy.io`. The driver gets it as
`VERIFY_ENV_URL` (falling back to `plan.json` `env_base_url`). Do not take it from `config.yml` or other e2e
env vars. The login page is the base URL itself (the app redirects unauthenticated requests to it).

## Credentials

Resolved by `resolveCreds` in `e2e-tests/shell_scripts/skills/verify_fix/lib/run-tools.mjs` — never a shared
default account:
- Local: creds in the run message → signed-in Chrome session (never sign in/out) → creds written in the
  ticket → `VERIFY_EMAIL` / `VERIFY_PASSWORD` (shell env or `.env.local`) → qa_automation `EMAIL_MAIN` /
  `PASSWORD_MAIN` → saved
  session (`VERIFY_STORAGE_STATE`) → one ask (no usable login). Phase 0 checks this with
  `write-creds.sh --check` (prints source + email only; never read `.env.local` yourself).
- Jenkins: run message → `VERIFY_EMAIL` / `VERIFY_PASSWORD` → `EMAIL_MAIN` / `PASSWORD_MAIN` → `EMAIL` / `PASSWORD` → ticket `blocked: missing_creds`.
  Never from ticket text.

The password only ever reaches the per-plan `creds.env` (gitignored, deleted after the run). Never hardcode,
log, or put it in `plan.json`. `prophecy.io` emails are Google-SSO on staging (pitfalls.md): use a non-SSO
account for automated password login.

## Selectors (XPath, from `pageObjects/loginSignup/login.ts:29-48`)

| Field         | XPath                                                                  |
| ------------- | ---------------------------------------------------------------------- |
| Email input   | `//input[@placeholder="Enter your Email" or @placeholder="Email Address" or @placeholder="Enter your email"]` |
| Password input| `//input[@placeholder="Password" or @name="password"]`                  |
| Sign In button| `//span[normalize-space()="Sign In" or text()="Sign in"]`               |
| Continue (signup-style flow) | `//button[normalize-space()="Continue"]`                  |
| Failed login msg | `//*[contains(text(), 'Unable to Authenticate')]`                   |
| Forgot pwd    | `//*[contains(text(),'Forgot password')]`                              |

## Flow (email/password)

1. Navigate to base URL — wait for both the email input and the Continue button to be
   visible (the page may render either form first).
2. Fill email → click Continue (if present) → fill password → click Sign In.
3. Verify success with the **login success proof** below — never assume.

## Login success proof  (post-auth anchors — used by the cred fail-fast gate)

> ⚠️ **Do NOT use `data-test-id='prophecyLogo'` as login proof.** It renders on the **Signin
> page itself** (`prophecy-frontend/frontend/core/src/pages/auth/Signin.tsx:178`), the signup
> form, and the maintenance page — asserting it after submitting credentials yields a false PASS
> when login actually failed (you're still on signin). Verified 2026-06-22 at v4.2.9.

A valid login is proven by a **post-auth-only** anchor, which differs by shell (pick via the
detected edition — `editions/ROUTER.md`):

| Shell (URL base) | Post-auth anchor (only renders when authenticated) | Source |
| --- | --- | --- |
| Standard `/metadata` | `//*[@data-test-id='side-nav-logout-button']` (or `//button[contains(@data-test-id,'more-nav')]`) | `prophecy-frontend/.../layout/components.tsx:628` (`:1030`) |
| Vertical `/professional`, `/finance` | `//*[@data-test-id='vertical-nav-user-profile-button']` | `prophecy-frontend/.../layout/VerticalAppSideNavbar.tsx:499` |

If the edition is uncertain, wait for **either** anchor (union). qa corroboration:
`home.ts verifyOnHomePageExact()` (`:2906`) waits on `moreSettings`
(`//button[contains(@data-test-id,'more-nav')]` `:522`) + `commonActionsSeeDataset`
(`//*[text()='See Datasets']` `:563`).

**Failure signal (login did NOT succeed):** the post-auth anchor never appears within timeout,
**or** the email/password inputs are still visible, **or**
`//*[contains(text(), 'Unable to Authenticate')]` is present (`login.ts`). Any of these → treat
credentials as invalid (cred fail-fast).

## Logout / account switch — session reset, NEVER UI clicks

Never click the logout button (`side-nav-logout-button` via `home.ts logoutFromAccount()`,
`e2e-tests/pageObjects/home.ts:2900`): it is not rendered on staging/regression sidebars
(see pitfalls.md) and produces hallucinated retry loops.

- **Headless driver:** nothing to do — every run gets a fresh browser context (seeded only from the
  fleet's saved session), so state is clean. There is no logout step verb and none is needed.
- **Interactive Playwright MCP:** reset the session, then hard-navigate:
  `browser_evaluate`: `localStorage.clear(); sessionStorage.clear();
  document.cookie.split(';').forEach(c => document.cookie =
  c.replace(/=.*/, '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/'));`
  then `browser_navigate` to the base URL. (HttpOnly cookies can survive JS clearing — if the
  session persists, prefer a fresh driver run over fighting the MCP session.)

## SSO (Google, Azure, OKTA)

Not used in the verification flow by default — but supported by `login.ts` via `clickGauth`,
`clickSAMLLogin`. The verify-fix scripts never type SSO credentials. A ticket that requires SSO needs either
a non-SSO password account or a saved session from a manual SSO sign-in (a storageState file named by
`VERIFY_STORAGE_STATE`) — a saved session is a usable login on its own (no password, no preflight; a dead
session blocks the case as `missing_creds`). Neither available: local → the one ask; Jenkins →
`blocked: missing_creds` with the provider named.

**Saving a session (local, the SSO path):** the user runs
`bash e2e-tests/shell_scripts/skills/verify_fix/save-session.sh --env-url <env>` — a headed Chromium opens
at the env, they sign in by hand (password or Google / Azure / OKTA SSO; the script never sees credentials),
and once a post-auth anchor above renders the storageState is written with mode 0600 to the gitignored
`.verify-fix-sessions/<host>.json` (`--out <file>` overrides; never under `.verify-fix-runs/`). Then
`VERIFY_STORAGE_STATE=.verify-fix-sessions/<host>.json` in `.env.local` (relative paths resolve from the repo
root). Re-run it when a case reports a dead session (`missing_creds`). Never commit, archive or share it.

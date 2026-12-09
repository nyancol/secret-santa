---
name: dev-env
description: >-
  Run secret-santa in dev mode with secrets delivered in memory by the
  with-santa-dev launcher (AppRole login, fetch, immediate token revoke).
  Use when a worktree needs to run the dev server or tests — no .env.dev is
  needed or wanted.
---

# Secret-Santa Dev Env Skill

Secrets for dev live in OpenBao and are injected into process memory at
launch time. There is **no `.env.dev`** in worktrees — the app reads
`process.env` directly (`src/config.ts`), and `mise run dev` sources
`.env.dev` only if the file exists, so launcher-injected env flows through
untouched.

## Where the secrets are

Read by the `santa-dev` AppRole, fetched per launch:

```
secret/santa/dev/app                  { app_origin, session_secret }
secret/santa/dev/pocketid/client_u2m  { client_id, client_secret, issuer }
```

- Dev has **no** resend/SMTP secrets — email is a preprod/prod capability.
  Do not invent `SMTP_*` values.
- The stitch token (`secret/tooling/stitch`) is not part of the dev env;
  fetch it only in the specific command that needs it:
  `bao kv get -field=access_token secret/tooling/stitch`.

## How to run the project

```bash
with-santa-dev mise run dev
# or any other command:
with-santa-dev bun test
```

The launcher (~/.local/bin/with-santa-dev):

1. logs in with the santa-dev AppRole (credentials live outside every repo
   at `~/.config/openbao/santa-dev/`),
2. fetches the values above,
3. **revokes the token immediately** — values are already in RAM, so the
   process never holds a live OpenBao token,
4. `exec`s the command with the secrets as environment.

## Rules

- Never create `.env*` files in worktrees; never `cat` secrets into
  terminals, logs, or commits.
- Rotation in OpenBao? The next `with-santa-dev` launch picks it up — no
  files to update anywhere.
- The launcher needs the local OpenBao server reachable on
  `127.0.0.1:8200` (`docker compose ps` in the OpenBao deployment). If
  login fails with a 403 and re-running doesn't help, the AppRole SecretID
  may have been rotated — report; don't improvise.
- Ad-hoc secret reads outside the launcher (debugging) belong in an admin
  shell: `BAO_ADDR=http://127.0.0.1:8200 bao login -method=oidc`, then
  `bao kv get …` — the santa-dev identity is not for interactive poking.

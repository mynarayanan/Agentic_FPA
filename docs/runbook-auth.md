# Runbook: accounts, roles and sign-in

## First administrator

Run once against your database (it applies pending migrations first):

```powershell
$env:DATABASE_URL = "postgres://...?sslmode=require"
pnpm auth:create-user --id yourname --name "Your Name" --role ADMIN
```

You are asked for a temporary password (not shown while typing; 12+ characters). You must change it at first sign-in. To script it, set `NEW_USER_PASSWORD` instead. Add `--no-change` only for throwaway demo accounts.

Then sign in at `/login`, open **Users**, and add the rest of the team.

## Roles

| Role                     | View | Ask AI agent to generate | Validate (level 2) | Authorise (level 3)                  | Reject / modify | AI wording | Manage users |
| ------------------------ | ---- | ------------------------ | ------------------ | ------------------------------------ | --------------- | ---------- | ------------ |
| Viewer                   | yes  | no                       | no                 | no                                   | no              | no         | no           |
| Finance business partner | yes  | yes                      | **yes**            | no                                   | yes             | yes        | no           |
| Finance manager          | yes  | yes                      | **yes**            | no                                   | yes             | yes        | no           |
| Controller               | yes  | yes                      | no                 | **yes** (up to the delegation limit) | yes             | yes        | no           |
| CFO                      | yes  | yes                      | no                 | **yes** (any amount)                 | yes             | yes        | no           |
| Administrator            | yes  | no                       | no                 | no                                   | no              | no         | **yes**      |

On top of the role, the approval rules still apply: nobody can validate or authorise something they requested, proposed, modified or already validated.

## Everyday tasks (Users screen)

- **Add a person:** login name, display name, role and a temporary password (use _Suggest_). Share the password through a different channel from the login name. They must change it at first sign-in.
- **Change a role:** takes effect on their next request. You cannot change your own role.
- **Deactivate:** signs them out everywhere and blocks sign-in. The history stays. You cannot deactivate yourself or the last administrator.
- **Locked out:** after five wrong passwords an account is locked for 15 minutes. _Unlock_ clears it early.
- **Forgotten password:** _Reset password_ sets a new temporary password, signs them out everywhere and forces a change.

## What is recorded

The security log (Users screen, newest first) records sign-ins, failures, lockouts, account creation, role changes, deactivation, unlocks and password events. It is append-only. It never contains passwords, password hashes, session tokens or attempted usernames.

## Deploying

Sessions use a `Secure` cookie in production, so serve the app over HTTPS (Vercel does). Nothing else needs configuring: there is no shared secret or token. Migrations `0003` and `0004` add the account tables; run `pnpm db:migrate` after deploying a new version.

## Known limits (see docs/assumptions-log.md)

No multi-factor authentication, no single sign-on, and no rate limiting beyond per-account lockout.

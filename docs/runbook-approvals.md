# Runbook: recommendations and approvals

## Who can do what

Approvals need an account with the right role: see the table in `docs/runbook-auth.md`. The screens offer only the steps your role allows, and the server enforces them. The person acting is whoever is signed in: the request body never names an actor.

## Walk through the flow in the app

1. Sign in as a finance user (for example a finance manager) and open **Actions**. Choose **Generate recommendations**. You are recorded as the requester and can never validate or authorise those items.
2. Sign in as a _different_ finance business partner or finance manager and choose **Validate (level 2)** on a proposal.
3. Sign in as a controller (up to the delegation limit) or the CFO and choose **Authorise (level 3)**. Items above 2 Cr need the CFO.
4. Open the item's **History** to see each step, who took it, and that the chain is intact. `GET /api/audit/verify` checks every chain.

## Using the API (Windows PowerShell)

```powershell
$app = "https://YOUR-APP.vercel.app"
# Sign in; the session cookie is kept in $s
Invoke-RestMethod -Method Post -Uri "$app/api/auth/login" -SessionVariable s -ContentType 'application/json' -Body (@{ username = "vera"; password = "<your password>" } | ConvertTo-Json)
Invoke-RestMethod -Method Post -Uri "$app/api/recommendations/AI-INS-00002/events" -WebSession $s -ContentType 'application/json' -Body (@{ type = "VALIDATE" } | ConvertTo-Json)
```

Bodies carry only what is being done (`type`, and `justification` or `amount_inr` where needed). Other events: `REJECT` and `MODIFY` need `justification` (10+ characters); `MODIFY` also needs `amount_inr`.

## What the API refuses (and the status you get)

| Situation                                                            | Status | Code                                    |
| -------------------------------------------------------------------- | ------ | --------------------------------------- |
| Wrong role for the step                                              | 403    | ROLE_NOT_PERMITTED                      |
| Requester, proposer, modifier or validator acting again              | 403    | SEGREGATION_OF_DUTIES                   |
| Controller authorising more than 2 Cr                                | 403    | DELEGATION_LIMIT                        |
| Skipping a level, repeating a step, acting after AUTHORISED/REJECTED | 409    | INVALID_TRANSITION / TERMINAL_STATE     |
| Reject or modify without a justification, bad amount                 | 422    | JUSTIFICATION_REQUIRED / INVALID_AMOUNT |
| Unknown item                                                         | 404    | NOT_FOUND                               |
| The log fails its integrity check                                    | 500    | AUDIT_CORRUPT                           |

## Integrity checks

`GET /api/audit/verify` (or `pnpm db:verify`) checks every hash chain and that every stored status equals what its log replays to. A non-200 response means something was changed outside the application.

## Developer reset (never in production)

`pnpm --filter @fpa/db cli reset-audit --i-understand-this-destroys-the-audit-log` clears all recommendations and history. It is not available over HTTP.

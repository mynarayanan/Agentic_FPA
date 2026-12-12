# ADR-008: Accounts, server-side sessions and role-based permissions

Status: accepted

Context: The first versions trusted whatever identity a caller asserted, guarded by one shared token. Segregation of duties and the audit trail are only meaningful if the system knows who is acting.

Decision:

1. **Accounts in the database.** Passwords are hashed with scrypt (N=16384, r=8, p=1), a unique random salt each, and verified in constant time. Hashes are upgraded at next sign-in if parameters are raised. The password policy follows NIST 800-63B: length first (12 to 128 characters), a denylist, and no name or username inside the password. There is no composition rule and no forced rotation.
2. **Server-side sessions.** A random 256-bit token goes to the browser in an `HttpOnly`, `SameSite=Lax`, (in production) `Secure` cookie. Only its SHA-256 is stored, so a database leak yields no usable sessions. Sessions end after 8 hours idle or 12 hours absolute, are revoked on logout, deactivation, password reset, and (other sessions) password change. Role and active state are read from the database on every request, so a change takes effect at once.
3. **No account enumeration.** Unknown, inactive, locked and wrong-password sign-ins return the same message and cost the same time (a dummy hash is computed). Attempted usernames are never logged.
4. **Lockout.** Five consecutive failures lock the account for 15 minutes. Attempts during a lock are ignored and do not extend it, so hammering an account cannot keep its owner out.
5. **Roles and capabilities.** Capabilities (view, generate, validate, authorise, reject, modify, use AI, manage users) are granted by role. No role can both validate and authorise. Administrators manage accounts only and hold no approval authority. The approval state machine still enforces segregation of duties on identities.
6. **Identity from the session, never the request.** Approval endpoints take the actor from the session; a body that names an actor is rejected. Recommendations are requested by the signed-in user.
7. **CSRF.** Writes must be same-origin (Origin or Sec-Fetch-Site) and `application/json`, on top of `SameSite=Lax`. Redirect targets after sign-in are limited to same-site relative paths.
8. **Safeguards for administrators.** You cannot change or deactivate yourself, and the last active administrator cannot be demoted or deactivated.
9. **Security log.** Sign-ins, failures, lockouts, account and role changes and password events are appended to a log the database refuses to update or delete. It never contains passwords, hashes, tokens or attempted usernames.

Consequences: Approvals are attributable to authenticated people. Not yet addressed: multi-factor authentication, single sign-on (the design leaves room: sessions and roles are independent of how a user proves identity), distributed rate limiting across many accounts or addresses (needs an edge or WAF control), and password-breach screening beyond the short denylist.

# VELTRIX Access Control Design

## Release requirement

The application is intended for one owner administrator and up to ten read-only student accounts. The role boundary must be enforced by the server and PostgreSQL, not by hiding controls in the browser.

This document defines the implementation contract. It does not claim that authentication, users, or policies have been provisioned in a live Supabase project.

## Identity and roles

- Authentication provider: Supabase Auth.
- Application roles: `owner` and `student`.
- Every authenticated user maps to one application profile.
- Exactly one active owner is expected for the initial deployment.
- Student accounts are individually revocable and capped at ten active accounts.
- Role assignment is administrative data. A browser-supplied role, user metadata field, URL parameter, or request body is never authoritative.

## Permission matrix

| Capability | Owner | Student |
|---|---:|---:|
| View terminal and market structure | Yes | Yes |
| View active and historical signals | Yes | Yes |
| View journal and analytics | Yes | Yes |
| Export permitted reports | Yes | Optional, read-only |
| Create or amend signal records | Yes, via validated server workflow | No |
| Change strategy and risk settings | Yes | No |
| Manage student access | Yes | No |
| Change data-feed configuration | Yes | No |
| View administrative audit log | Yes | No |

Students can read shared workspace data only while their account is active. A revoked or suspended account must lose access on the next server authorization check.

## Required server request flow

1. Validate the Supabase Auth access token using the supported server-side Supabase Auth verification path.
2. Resolve the authenticated subject to the application profile in the database.
3. Confirm that the profile is active and its role is recognised.
4. Authorize the requested operation using a server-side permission function.
5. For writes, validate the complete lifecycle transition with the domain service before calling the server-only journal RPC.
6. Rely on PostgreSQL RLS and restricted grants as a second enforcement layer.
7. Record owner actions and access changes in an append-only administrative audit trail.

Do not decode a JWT and trust its claims without signature, issuer, audience and expiry validation. Do not accept role values from client-side state.

## Database policy principles

- Enable RLS on every user-facing table.
- Keep the service-role key exclusively in server runtime secrets. Never expose it through a `NEXT_PUBLIC_` variable or browser bundle.
- Students receive SELECT-only access to explicitly shared workspace tables.
- Students receive no INSERT, UPDATE or DELETE permissions on strategy, signal, journal, feed configuration, profiles or audit records.
- Owner writes should pass through server routes with explicit authorization and domain validation. Avoid broad client-side owner write policies.
- Restrict profile reads so users cannot enumerate private account details.
- The service-role RPC functions remain server-only. They are not a substitute for authenticating the caller at the application boundary.
- Use database constraints and atomic RPC transactions to preserve signal and event consistency.

## Account lifecycle

- Owner creates or invites a student through the authentication provider.
- Server creates or activates the matching profile only after identity verification.
- The active-student count is checked transactionally before granting a new student role.
- Owner may suspend or revoke a student.
- Revocation disables the profile and invalidates or blocks subsequent application requests. Token revocation/session termination should be performed through the authentication provider where supported.
- Ownership transfer is a separate, audited administrative operation; it must not be exposed as a normal student-management action.

## Operational safeguards

- Enforce rate limits on authentication-sensitive and write endpoints.
- Use CSRF protection appropriate to the selected session transport.
- Keep session cookies Secure, HttpOnly and SameSite where cookie-based sessions are used.
- Validate request bodies with strict schemas and reject unknown or malformed fields.
- Avoid returning database errors, service credentials or internal stack traces to clients.
- Log actor ID, action, target record, timestamp and outcome. Never log access tokens or secrets.
- Apply account lockout or abuse controls through the identity provider where available.
- Back up the database and test restoration before production use.

## Provisioning dependencies

The following require an authorised live Supabase project and are intentionally not performed in this repository-only stage:

- Create/configure the Supabase Auth project and redirect URLs.
- Provision the owner identity and secure recovery method.
- Apply profile, role, workspace and administrative-audit migrations.
- Configure and test RLS policies against real owner and student identities.
- Configure server environment variables and secret storage.
- Test student revocation, session expiry, concurrent student-cap enforcement and unauthorised write attempts.

## Acceptance tests before release

- Anonymous users cannot access protected pages or APIs.
- Student cannot create, update, delete or alter signals, journal entries, strategy settings or user roles by calling APIs directly.
- Student cannot elevate role by changing request payloads or user-editable metadata.
- Owner can perform permitted actions and every administrative mutation is audited.
- A suspended student loses access on the next server authorization check.
- The eleventh active student invitation is rejected under concurrent requests.
- Service-role credentials never appear in browser assets, API responses or logs.
- Database RLS independently blocks unauthorised direct client requests.

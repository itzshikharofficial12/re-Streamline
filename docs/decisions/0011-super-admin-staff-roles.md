# ADR-0011: Super admin role, staff invites and audit log

- **Status:** Accepted
- **Date:** 2026-12-13

## Context

StreamLine had one platform role, `ADMIN`, granted by a database update or a CLI. Before
launch, the owner needs:

- a role that controls the whole platform;
- a way to add or remove other admins from the web app, by email;
- a record of what each admin did.

## Decision

- **Roles:** `UserRole` gains `SUPER_ADMIN`.
  - `ADMIN` keeps moderation: reports, users, live streams, categories.
  - `SUPER_ADMIN` adds **Staff & roles** and the **audit log**.
  - Both count as staff (`isStaff()` in `@streamline/types`) and keep their chat moderator
    powers in the realtime service.
- **Staff by email** (`POST /admin/staff`):
  - If an account already uses that email, it gets the role immediately.
  - Otherwise a `staff_invites` row is stored, an invite email is sent, and signup applies the
    role and deletes the invite.
- **Safety rules:**
  - The last active super admin cannot be demoted.
  - Staff cannot be suspended until they are removed from staff.
  - Suspended accounts cannot be made staff.
- **Audit log** (`audit_logs`), append-only:
  - It records the actor plus a snapshot of their name, the action, the target and the details.
  - Every console action writes one: suspend, unsuspend, force-end, resolve/dismiss report,
    staff invite/role/cancel, and category create/update/delete.
  - Writes are best-effort and never block the action.
- **Bootstrap:** use `create-admin <email> <username> --super`, or one SQL update in
  production. After that everything happens in the UI.

## Alternatives considered

- **A permissions table with fine-grained grants:** too much for a small team. Two roles cover
  the real needs.
- **Environment-variable super admins (`SUPER_ADMIN_EMAILS`):** changing them needs a redeploy,
  and staff changes would leave no audit trail.

## Consequences

- One migration: `20261213200000_super_admin_staff_audit`.
- The admin console has its own pages (`/admin`, `/reports`, `/users`, `/streams`,
  `/categories`, `/staff`, `/audit`). Staff and audit are hidden from non-super-admins and
  enforced by `requireSuperAdmin`.

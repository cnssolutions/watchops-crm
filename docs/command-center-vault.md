# Command Center + Vault + Posting pipeline

One station in the Marketing CRM for every Muse account. Production cold
outreach stays PAUSED, the Saleshandy sequence stays paused, and nothing
publishes without Connor approval.

## Where
- `/command` - Task queue (cold outreach paused / photo editing / video
  editing / posting / general), Posting pipeline, Chat/notes, Approvals,
  Playbooks & roles, Vault tab.
- `/vault` - the password vault on its own page.
- Existing pages still work: Content Studio (`/studio`), Publishing
  Calendar (`/calendar`), Email Ops, Agents, Integrations, Audit Log.

## Posting pipeline (queue only, start today)
1. Command Center > Posting: queue a post (brand, platform, caption,
   proposed date/time, owner, linked asset). It starts as Draft.
2. Send to review. A different person than the author approves.
3. Approved posts can join the Scheduled queue. That is a CRM plan only:
   it does not schedule anything on Facebook/Instagram.
4. Only after Connor says go: schedule in Meta Business Suite, then record
   the live URL + post ID in the Publishing Calendar after it publishes.
Asset library and the content calendar/scheduler queue are on the same tab.
Playbooks tab has checklists: Canva design/export, ChatGPT copy,
Facebook/Instagram scheduling, photo editing, video editing, and role
assignments for every Muse account.

## Vault security model
- Entries are AES-256-GCM ciphertext in the database; plaintext passwords
  are never stored, listed, logged or put in GitHub/chat.
- The encryption key is the `VAULT_MASTER_KEY` Base44 secret (32 random
  bytes, base64). It is not in the repo or database. The vault fails closed
  (disabled) until an admin sets it. Back it up outside the app: losing it
  makes entries undecryptable; rotating it requires re-encrypting entries.
- Access uses the authenticated Base44 or Muse account and its assigned
  vault role. Entry permissions are checked by the server on each request.
- Revealed passwords hide after 30 seconds.
- Per-entry permissions: vault admins see all active entries; members see
  entries granted to their user ID or role (blank permissions = admins only).
- Every view, copy, create/update/revoke, grant and access revoke is
  written to the Audit Log and shown in the vault admin panel.
- Admin revoke wipes an entry's ciphertext; revoked account access is
  denied on subsequent requests.
- Vault entities deny all direct reads/writes; only authenticated and
  authorized server functions and Muse API handlers touch them.

## First-time setup (Connor / app admin)
1. Base44 app Settings > Secrets: add `VAULT_MASTER_KEY` (32 random bytes,
   base64, generated in a password manager). Keep an offline backup.
2. Sign in and open `/vault`.
3. Click "Add dummy test entry", View and Copy it, check the audit log,
   then Revoke the dummy entry. Only then add real passwords.
4. Grant each Muse account vault access (member or admin) in the admin
   panel; access is available on their next visit.
5. Add real entries with allowed CRM roles per entry.

## Muse account login (no Base44 invite)
Muse accounts log in at `/muse-login` (also `/muse`) with username +
password. Connor stays admin through Base44. To add an account: Command
Center > Muse accounts > Create, copy the one-time invite code shown once,
hand it to that account; they redeem it at `/muse-login` and set their own
password (10+ chars). Codes expire in 7 days, only hashes are stored, 5
failed logins locks for 15 minutes, sessions last 12 hours (token hashed),
and Connor can revoke/reactivate, change role/lanes (manager / outreach /
creative / posting), clear login lockouts and regenerate
invite/reset codes in the same tab. Vault access is separate: grant a
vault role there; access uses the signed-in account. The app is
public at the platform level so Muse accounts can reach the login page;
all CRM pages still require Base44 sign-in and all data requires either a
Base44 session or a Muse session plus the applicable permissions.

## GitHub sync (Codex coordination)
Repo: `cnssolutions/watchops-crm`, branch `main`, connected in Base44 with
automatic sync. Pull from GitHub before building, push after; coordinate
branches/PRs instead of overwriting Codex work. No secrets, passwords,
or master keys in the repo, ever.

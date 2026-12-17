import { z } from 'zod';
import { createServerFn } from '@tanstack/react-start';
import { requireUser } from '@/lib/auth-middleware';
import { svc, first, crmRole, httpError, audit, actorOf } from '@/lib/crm-core.server';
import { encryptSecret, decryptSecret, sha256B64, masterKeyConfigured } from '@/lib/vault-crypto';
import { masterKey, ensureAccess, requireVaultAccess, assertVaultAdmin, canSeeEntry, auditVault, publicEntry } from '@/lib/vault.server';
import { listCommandPeople, resolveCommandPerson } from '@/lib/command-people.server';
import { effectiveLanes } from '@/lib/command-people';
import { uploadCommandFile, commandFileLink, fileLinkSchema } from '@/lib/command-files.server';
import { normalizeUsername, normalizeInvite, publicAccount } from '@/lib/muse-auth.server';

function requireCrm(user) { if (!crmRole(user)) throw httpError(403, 'FORBIDDEN', 'No CRM role assigned. Ask an admin to assign one.'); }
const items = (res) => (Array.isArray(res) ? res : res.items ?? []);

// ---------- Command Center ----------
export const getCommandCenter = createServerFn({ method: 'GET' }).middleware([requireUser]).handler(async ({ context }) => {
  requireCrm(context.user);
  const s = svc(context);
  const [tasks, messages, campaigns, reviewPosts, reviewAssets, queuePosts, libraryAssets, people] = await Promise.all([
    s.entities.CommandTask.list('-created_date', 300),
    s.entities.CommandMessage.list('-created_date', 100),
    s.entities.Campaign.filter({ status: 'pending_approval' }, { sort: '-created_date', limit: 50 }),
    s.entities.ContentPost.filter({ status: 'in_review' }, { sort: '-created_date', limit: 50 }),
    s.entities.ContentAsset.filter({ status: 'in_review' }, { sort: '-created_date', limit: 50 }),
    s.entities.ContentPost.list('scheduled_at', 300),
    s.entities.ContentAsset.list('-created_date', 200),
    listCommandPeople(context),
  ]);
  return { people, tasks: items(tasks), messages: items(messages).reverse(), approvals: { campaigns: items(campaigns), posts: items(reviewPosts), assets: items(reviewAssets) }, posting_queue: items(queuePosts).filter((p) => p.status !== 'published'), asset_library: items(libraryAssets) };
});

export const saveCommandTask = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64).optional(), title: z.string().trim().min(1).max(200), description: z.string().max(4000).optional(), category: z.enum(['cold_outreach', 'photo_editing', 'video_editing', 'posting', 'general']), status: z.enum(['queue', 'in_progress', 'review', 'approved', 'done', 'blocked']).optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(), assignee_id: z.string().max(64).optional(), assignee_label: z.string().max(200).optional(), due_at: z.string().max(40).optional(), file_url: z.string().max(2000).optional(), file_name: z.string().max(300).optional(), notes: z.string().max(4000).optional() }))
  .handler(async ({ data, context }) => {
    requireCrm(context.user);
    if (data.status === 'approved' && !['Admin', 'Marketing', 'Email Ops'].includes(crmRole(context.user))) throw httpError(403, 'FORBIDDEN', 'Only Admin, Marketing or Email Ops can approve.');
    const { id, assignee_label: _ignored, ...fields } = data;
    if (fields.assignee_id !== undefined) fields.assignee_label = (await resolveCommandPerson(context, fields.assignee_id))?.name ?? '';
    const patch = { ...fields, ...(data.status === 'approved' ? { approved_by: context.user.email } : {}) };
    const rec = id ? await svc(context).entities.CommandTask.update(id, patch) : await svc(context).entities.CommandTask.create({ status: 'queue', priority: 'normal', ...patch, created_by: context.user.email });
    await audit(context, actorOf(context.user), { action: id ? 'command_task_update' : 'command_task_create', record_type: 'CommandTask', record_id: rec.id ?? id, after: { title: rec.title, category: rec.category, status: rec.status } });
    return rec;
  });

export const deleteCommandTask = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64), confirmed: z.literal(true) }))
  .handler(async ({ data, context }) => {
    if (crmRole(context.user) !== 'Admin') throw httpError(403, 'FORBIDDEN', 'Admins only.');
    await svc(context).entities.CommandTask.delete(data.id);
    await audit(context, actorOf(context.user), { action: 'command_task_delete', record_type: 'CommandTask', record_id: data.id });
    return { ok: true };
  });

export const postCommandMessage = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(z.object({ body: z.string().trim().min(1).max(4000), kind: z.enum(['chat', 'note']).default('chat'), task_id: z.string().max(64).optional(), file_url: z.string().max(2000).optional(), file_name: z.string().max(300).optional(), pinned: z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    requireCrm(context.user);
    return svc(context).entities.CommandMessage.create({ ...data, channel: 'general', author_id: context.user.id, author_label: context.user.full_name || context.user.email });
  });

// Private attachments use the same storage integration as Content Studio.
export const uploadCommandAttachment = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator((form) => { if (!(form instanceof FormData)) throw httpError(400, 'FILE', 'Multipart form required.'); return form; })
  .handler(({ data, context }) => uploadCommandFile(context, { ...actorOf(context.user), label: context.user.full_name || context.user.email }, data, context.user));
export const getCommandAttachment = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(fileLinkSchema)
  .handler(({ data, context }) => commandFileLink(context, data, context.user));

// ---------- Vault ----------
export const getVaultStatus = createServerFn({ method: 'GET' }).middleware([requireUser]).handler(async ({ context }) => {
  const access = await ensureAccess(context, context.user);
  return { configured: masterKeyConfigured(masterKey()), has_access: !!access && !access.revoked && ['admin', 'member'].includes(access.vault_role), revoked: !!access?.revoked, vault_role: access?.vault_role ?? null, is_app_admin: context.user.role === 'admin' };
});

export const listVaultEntries = createServerFn({ method: 'POST' }).middleware([requireUser])
  .handler(async ({ context }) => {
    const access = await requireVaultAccess(context, context.user);
    const entries = items(await svc(context).entities.VaultEntry.list('-created_date', 500));
    return entries.filter((e) => canSeeEntry(context.user, access, e)).map(publicEntry);
  });

// One audited reveal per call. purpose=copy lets the UI copy without showing.
export const revealVaultEntry = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64), purpose: z.enum(['view', 'copy']) }))
  .handler(async ({ data, context }) => {
    const access = await requireVaultAccess(context, context.user);
    const entry = await svc(context).entities.VaultEntry.get(data.id);
    if (!entry || !canSeeEntry(context.user, access, entry)) throw httpError(403, 'FORBIDDEN', 'You do not have access to this vault entry.');
    const password = await decryptSecret(entry, masterKey());
    await auditVault(context, context.user, data.purpose === 'copy' ? 'vault_entry_copied' : 'vault_entry_viewed', 'VaultEntry', entry.id, { service: entry.service, username: entry.username ?? '', purpose: data.purpose });
    return { password };
  });

export const saveVaultEntry = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64).optional(), service: z.string().trim().min(1).max(200), username: z.string().max(300).optional(), url: z.string().max(2000).optional(), category: z.string().max(80).optional(), notes: z.string().max(2000).optional(), password: z.string().min(1).max(1000).optional(), allowed_user_ids: z.array(z.string().max(64)).max(100).default([]), allowed_roles: z.array(z.string().max(60)).max(20).default([]), is_dummy: z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    const access = await requireVaultAccess(context, context.user);
    assertVaultAdmin(access);
    const { id, password, ...fields } = data;
    if (!id && !password) throw httpError(400, 'VAULT_PASSWORD_REQUIRED', 'A password is required for a new entry.');
    const encrypted = password ? await encryptSecret(password, masterKey()) : {};
    const rec = id
      ? await svc(context).entities.VaultEntry.update(id, { ...fields, ...encrypted, updated_by: context.user.email })
      : await svc(context).entities.VaultEntry.create({ ...fields, ...encrypted, status: 'active', created_by: context.user.email, updated_by: context.user.email });
    await auditVault(context, context.user, id ? 'vault_entry_updated' : 'vault_entry_created', 'VaultEntry', rec.id ?? id, { service: fields.service, is_dummy: !!fields.is_dummy });
    return publicEntry(rec);
  });

export const revokeVaultEntry = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64), confirmed: z.literal(true) }))
  .handler(async ({ data, context }) => {
    const access = await requireVaultAccess(context, context.user);
    assertVaultAdmin(access);
    const entry = await svc(context).entities.VaultEntry.update(data.id, { status: 'revoked', ciphertext: '', iv: '', updated_by: context.user.email });
    await auditVault(context, context.user, 'vault_entry_revoked', 'VaultEntry', data.id, { service: entry.service });
    return { ok: true };
  });

export const listVaultAccess = createServerFn({ method: 'POST' }).middleware([requireUser])
  .handler(async ({ context }) => {
    const access = await requireVaultAccess(context, context.user);
    assertVaultAdmin(access);
    return items(await svc(context).entities.VaultAccess.list('-created_date', 200)).map((a) => ({ id: a.id, user_id: a.user_id, email: a.email, vault_role: a.vault_role, revoked: !!a.revoked }));
  });

export const grantVaultAccess = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(z.object({ user_id: z.string().max(64), vault_role: z.enum(['admin', 'member']) }))
  .handler(async ({ data, context }) => {
    const access = await requireVaultAccess(context, context.user);
    assertVaultAdmin(access);
    const target = await svc(context).entities.User.get(data.user_id);
    if (!target) throw httpError(404, 'NOT_FOUND', 'That user was not found. Invite them to the app first.');
    const existing = first(await svc(context).entities.VaultAccess.filter({ user_id: data.user_id }, { limit: 1 }));
    const rec = existing
      ? await svc(context).entities.VaultAccess.update(existing.id, { vault_role: data.vault_role, revoked: false, email: target.email })
      : await svc(context).entities.VaultAccess.create({ user_id: data.user_id, email: target.email, vault_role: data.vault_role, failed_attempts: 0, revoked: false });
    await auditVault(context, context.user, 'vault_access_granted', 'VaultAccess', rec.id, { email: target.email, vault_role: data.vault_role });
    return { ok: true };
  });

// Revoked access is rejected on each subsequent vault request.
export const manageVaultAccess = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(z.object({ access_id: z.string().max(64), action: z.literal('revoke') }))
  .handler(async ({ data, context }) => {
    const access = await requireVaultAccess(context, context.user);
    assertVaultAdmin(access);
    const rec = await svc(context).entities.VaultAccess.update(data.access_id, { revoked: true });
    await auditVault(context, context.user, 'vault_access_' + data.action, 'VaultAccess', data.access_id, { email: rec.email });
    return { ok: true };
  });

export const listVaultAudit = createServerFn({ method: 'POST' }).middleware([requireUser])
  .handler(async ({ context }) => {
    const access = await requireVaultAccess(context, context.user);
    assertVaultAdmin(access);
    const [entries, accesses] = await Promise.all([
      svc(context).entities.AuditLog.filter({ record_type: 'VaultEntry' }, { sort: '-timestamp', limit: 100 }),
      svc(context).entities.AuditLog.filter({ record_type: 'VaultAccess' }, { sort: '-timestamp', limit: 100 }),
    ]);
    return [...items(entries), ...items(accesses)].sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp))).slice(0, 100)
      .map((a) => ({ id: a.id, action: a.action, actor_label: a.actor_label, timestamp: a.timestamp, detail: a.after ?? null }));
  });

// ---------- Muse accounts (Connor admin via Base44) ----------
function assertAppAdmin(user) { if (user.role !== 'admin') throw httpError(403, 'FORBIDDEN', 'App admins only (Connor).'); }
function newInviteCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const raw = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8);
}
async function issueInvite(context, accountId) {
  const code = newInviteCode();
  await svc(context).entities.MuseAccount.update(accountId, { invite_code_hash: await sha256B64(normalizeInvite(code)), invite_expires_at: new Date(Date.now() + 7 * 864e5).toISOString() });
  return code; // shown once to Connor in the admin UI; only its hash is stored
}
export const listMuseAccounts = createServerFn({ method: 'GET' }).middleware([requireUser]).handler(async ({ context }) => {
  assertAppAdmin(context.user);
  return items(await svc(context).entities.MuseAccount.list('username', 200)).map(publicAccount);
});
export const createMuseAccount = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(z.object({ username: z.string().trim().min(3).max(200), display_name: z.string().trim().min(1).max(200), email: z.string().max(200).optional(), role: z.enum(['admin', 'manager', 'outreach', 'creative', 'posting']), lanes: z.array(z.string().max(60)).max(10).default([]), vault_role: z.enum(['none', 'member', 'admin']).default('none') }))
  .handler(async ({ data, context }) => {
    assertAppAdmin(context.user);
    const username = normalizeUsername(data.username);
    const existing = first(await svc(context).entities.MuseAccount.filter({ username }, { limit: 1 }));
    if (existing) throw httpError(409, 'USERNAME_TAKEN', 'That username already exists. Regenerate its invite code instead.');
    const rec = await svc(context).entities.MuseAccount.create({ ...data, lanes: effectiveLanes(data), username, failed_attempts: 0, revoked: false, created_by: context.user.email });
    const invite_code = await issueInvite(context, rec.id);
    await audit(context, actorOf(context.user), { action: 'muse_account_created', record_type: 'MuseAccount', record_id: rec.id, after: { username, role: data.role } });
    return { account: publicAccount(rec), invite_code };
  });
export const regenerateMuseInvite = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64) }))
  .handler(async ({ data, context }) => {
    assertAppAdmin(context.user);
    const account = await svc(context).entities.MuseAccount.get(data.id);
    const invite_code = await issueInvite(context, data.id);
    await audit(context, actorOf(context.user), { action: 'muse_invite_regenerated', record_type: 'MuseAccount', record_id: data.id, after: { username: account.username } });
    return { username: account.username, invite_code };
  });
export const manageMuseAccount = createServerFn({ method: 'POST' }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64), action: z.enum(['revoke', 'reactivate', 'clear_lockout']), role: z.enum(['admin', 'manager', 'outreach', 'creative', 'posting']).optional(), lanes: z.array(z.string().max(60)).max(10).optional(), vault_role: z.enum(['none', 'member', 'admin']).optional() }))
  .handler(async ({ data, context }) => {
    assertAppAdmin(context.user);
    const patch = { ...(data.role ? { role: data.role } : {}), ...(data.lanes ? { lanes: data.lanes } : {}), ...(data.vault_role ? { vault_role: data.vault_role } : {}) };
    if (data.action === 'revoke') Object.assign(patch, { revoked: true, session_token_hash: null, session_expires_at: null, invite_code_hash: null });
    if (data.action === 'reactivate') patch.revoked = false;
    if (data.action === 'clear_lockout') Object.assign(patch, { failed_attempts: 0, locked_until: null });
    const current = await svc(context).entities.MuseAccount.get(data.id);
    if (patch.role || patch.lanes) patch.lanes = effectiveLanes({ ...current, ...patch });
    const rec = await svc(context).entities.MuseAccount.update(data.id, patch);
    await audit(context, actorOf(context.user), { action: 'muse_account_' + data.action, record_type: 'MuseAccount', record_id: data.id, after: { username: rec.username, role: rec.role, vault_role: rec.vault_role } });
    return publicAccount(rec);
  });

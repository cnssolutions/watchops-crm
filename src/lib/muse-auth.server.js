import { svc, first, httpError } from '@/lib/crm-core.server';
import { hashPassword, verifyPassword, hashPin, verifyPin, randomB64, sha256B64, timingEqual, nextLockout, masterKeyConfigured, encryptSecret, decryptSecret, UNLOCK_TTL_MS } from '@/lib/vault-crypto';
import { listCommandPeople, resolveCommandPerson } from '@/lib/command-people.server';
import { effectiveLanes } from '@/lib/command-people';
import { masterKey, publicEntry } from '@/lib/vault.server';

// Muse-account login: username + password, no Base44 account or invite.
// Connor stays admin through Base44 and creates accounts / one-time invite
// codes in Command Center > Muse accounts. Passwords and session tokens
// are only ever stored hashed; 5 failures locks login for 15 minutes.
// The vault PIN is separate from the login password.
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const normalizeUsername = (u) => String(u ?? '').trim().toLowerCase();
const items = (res) => (Array.isArray(res) ? res : res.items ?? []);
export const publicAccount = (a) => ({ id: a.id, username: a.username, display_name: a.display_name, email: a.email ?? '', role: a.role, lanes: effectiveLanes(a), revoked: !!a.revoked, password_set: !!a.password_hash, invite_pending: !!a.invite_code_hash, locked_until: a.locked_until ?? null, last_login_at: a.last_login_at ?? null, vault_role: a.vault_role ?? 'none', vault_pin_set: !!a.vault_pin_hash });

export async function auditMuse(ctx, account, action, detail) {
  await svc(ctx).entities.AuditLog.create({ actor_id: account?.id ?? 'muse', actor_type: 'agent', actor_label: account ? 'muse:' + account.username : 'muse:unknown', action, record_type: 'MuseAccount', record_id: account?.id, after: detail, timestamp: new Date().toISOString() });
}
async function findByUsername(ctx, username) {
  return first(await svc(ctx).entities.MuseAccount.filter({ username: normalizeUsername(username) }, { limit: 1 }));
}
async function startSession(ctx, account) {
  const token = randomB64(32);
  const expires = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await svc(ctx).entities.MuseAccount.update(account.id, { session_token_hash: await sha256B64(token), session_expires_at: expires, failed_attempts: 0, locked_until: null, last_login_at: new Date().toISOString() });
  return { token, expires_at: expires, account: publicAccount(account) };
}
export async function museLogin(ctx, username, password) {
  const account = await findByUsername(ctx, username);
  const generic = () => httpError(401, 'MUSE_LOGIN', 'Wrong username or password, or no password set yet (redeem your invite code).');
  if (!account || account.revoked) throw generic();
  if (account.locked_until && Date.parse(account.locked_until) > Date.now()) throw httpError(423, 'MUSE_LOCKED', 'Too many failed logins. Try again after ' + account.locked_until + '.');
  if (!(await verifyPassword(password, account))) {
    const failed = (account.failed_attempts ?? 0) + 1;
    const locked_until = nextLockout(failed);
    await svc(ctx).entities.MuseAccount.update(account.id, { failed_attempts: failed, locked_until });
    await auditMuse(ctx, account, 'muse_login_failed', { failed_attempts: failed, locked_until });
    throw generic();
  }
  const session = await startSession(ctx, account);
  await auditMuse(ctx, account, 'muse_login', { role: account.role });
  return session;
}
export const normalizeInvite = (c) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export async function museRedeemInvite(ctx, username, code, newPassword) {
  const account = await findByUsername(ctx, username);
  if (!account || account.revoked || !account.invite_code_hash || !account.invite_expires_at || Date.parse(account.invite_expires_at) < Date.now() || !timingEqual(await sha256B64(normalizeInvite(code)), account.invite_code_hash)) {
    if (account) await auditMuse(ctx, account, 'muse_invite_failed', {});
    throw httpError(401, 'MUSE_INVITE', 'Invite code is wrong or expired. Ask Connor for a new one.');
  }
  const hashed = await hashPassword(newPassword);
  await svc(ctx).entities.MuseAccount.update(account.id, { ...hashed, invite_code_hash: null, invite_expires_at: null, failed_attempts: 0, locked_until: null });
  await auditMuse(ctx, account, 'muse_invite_redeemed', { role: account.role });
  return startSession(ctx, account);
}
export async function requireMuse(ctx, token) {
  if (!token) throw httpError(401, 'MUSE_SESSION', 'Log in first.');
  const account = first(await svc(ctx).entities.MuseAccount.filter({ session_token_hash: await sha256B64(token) }, { limit: 1 }));
  if (!account || account.revoked || !account.session_expires_at || Date.parse(account.session_expires_at) < Date.now()) throw httpError(401, 'MUSE_SESSION', 'Session expired or revoked. Log in again.');
  return account;
}
export async function museLogout(ctx, account) {
  await svc(ctx).entities.MuseAccount.update(account.id, { session_token_hash: null, session_expires_at: null, vault_token_hash: null, vault_token_expires_at: null });
  await auditMuse(ctx, account, 'muse_logout', {});
  return { ok: true };
}
const canApprove = (a) => ['admin', 'manager'].includes(a.role);

export async function museCommandData(ctx, account) {
  const s = svc(ctx);
  const [tasks, messages, queue, assets, brands, people] = await Promise.all([
    s.entities.CommandTask.list('-created_date', 300), s.entities.CommandMessage.list('-created_date', 100),
    s.entities.ContentPost.list('scheduled_at', 300), s.entities.ContentAsset.list('-created_date', 200), s.entities.Brand.list('name', 20), listCommandPeople(ctx),
  ]);
  return { people, account: publicAccount(account), tasks: items(tasks), messages: items(messages).reverse(), posting_queue: items(queue).filter((p) => p.status !== 'published'), asset_library: items(assets), brands: items(brands) };
}
export async function museSaveTask(ctx, account, d) {
  if (d.status === 'approved' && !canApprove(account)) throw httpError(403, 'FORBIDDEN', 'Only manager/admin Muse accounts approve. Send it to Review.');
  const { id, assignee_label: _ignored, ...fields } = d;
  if (fields.assignee_id !== undefined) fields.assignee_label = (await resolveCommandPerson(ctx, fields.assignee_id))?.name ?? '';
  const rec = id ? await svc(ctx).entities.CommandTask.update(id, fields) : await svc(ctx).entities.CommandTask.create({ status: 'queue', priority: 'normal', ...fields, created_by: 'muse:' + account.username });
  await auditMuse(ctx, account, d.id ? 'muse_task_update' : 'muse_task_create', { title: rec.title, status: rec.status });
  return rec;
}
export async function musePostMessage(ctx, account, d) {
  return svc(ctx).entities.CommandMessage.create({ body: d.body, kind: d.kind ?? 'chat', channel: 'general', author_id: 'muse:' + account.id, author_label: account.display_name + ' (' + account.username + ')' });
}
// Queue only: Muse accounts can draft/review; manager approves; scheduled
// queue is a plan. There is deliberately no publish action here.
export async function museQueuePost(ctx, account, d) {
  const brand = await svc(ctx).entities.Brand.get(d.brand_id);
  if (!brand) throw httpError(422, 'BRAND', 'Choose a brand.');
  if (d.asset_id) {
    const asset = await svc(ctx).entities.ContentAsset.get(d.asset_id);
    if (!asset || asset.brand_id !== d.brand_id) throw httpError(422, 'ASSET_BRAND', 'This asset belongs to another brand.');
  }
  const owner = d.owner_id ? await resolveCommandPerson(ctx, d.owner_id) : null;
  const rec = await svc(ctx).entities.ContentPost.create({ brand_id: d.brand_id, title: d.title, platform: d.platform, caption: d.caption, scheduled_at: d.scheduled_at, asset_id: d.asset_id, status: 'draft', author_id: 'muse:' + account.id, owner_id: owner?.id ?? 'muse:' + account.id });
  await auditMuse(ctx, account, 'muse_post_queued', { title: rec.title, platform: rec.platform });
  return rec;
}
export async function museTransitionPost(ctx, account, d) {
  const post = await svc(ctx).entities.ContentPost.get(d.id);
  if (!post || post.status === 'published') throw httpError(409, 'LOCKED', 'That post cannot change status.');
  if (d.to === 'approved') {
    if (!canApprove(account)) throw httpError(403, 'FORBIDDEN', 'Only manager/admin Muse accounts approve posts.');
    if (post.status !== 'in_review') throw httpError(409, 'BAD_STATE', 'Only posts in review can be approved.');
    if (post.author_id === 'muse:' + account.id) throw httpError(403, 'SELF_APPROVAL', 'A different person than the author must approve.');
  }
  if (d.to === 'scheduled' && post.status !== 'approved') throw httpError(409, 'BAD_STATE', 'Only approved posts join the scheduled queue. Publishing still needs Connor approval.');
  const patch = { status: d.to, ...(d.to === 'approved' ? { approved_by: 'muse:' + account.id } : {}), ...(d.to === 'draft' || d.to === 'in_review' ? { approved_by: '' } : {}) };
  const rec = await svc(ctx).entities.ContentPost.update(d.id, patch);
  await auditMuse(ctx, account, 'muse_post_' + d.to, { title: rec.title, platform: rec.platform });
  return rec;
}
// Vault for Muse accounts: separate PIN, same encryption/audit rules.
const vaultRoleMap = { outreach: 'Email Ops', creative: 'Marketing', posting: 'Marketing', manager: 'Marketing', admin: 'Admin' };
function museCanSee(account, entry) {
  if (entry.status !== 'active' || !account.vault_role || account.vault_role === 'none') return false;
  if (account.vault_role === 'admin') return true;
  const roles = entry.allowed_roles ?? [];
  return roles.includes(account.role) || roles.includes(vaultRoleMap[account.role]) || roles.includes('member') || (entry.allowed_user_ids ?? []).includes('muse:' + account.id);
}
export function museVaultStatus(account) {
  return { configured: masterKeyConfigured(masterKey()), vault_role: account.vault_role ?? 'none', pin_set: !!account.vault_pin_hash, locked_until: account.vault_locked_until ?? null };
}
export async function museVaultSetPin(ctx, account, pin, currentPin) {
  if (!account.vault_role || account.vault_role === 'none') throw httpError(403, 'VAULT_NO_ACCESS', 'Connor has not granted you vault access.');
  if (account.vault_pin_hash && !(currentPin && await verifyPin(currentPin, { pin_salt: account.vault_pin_salt, pin_hash: account.vault_pin_hash }, masterKey()))) throw httpError(401, 'VAULT_PIN', 'Enter your current vault PIN to change it, or ask Connor to reset it.');
  const hashed = await hashPin(pin, masterKey());
  await svc(ctx).entities.MuseAccount.update(account.id, { vault_pin_salt: hashed.pin_salt, vault_pin_hash: hashed.pin_hash, vault_failed_attempts: 0, vault_locked_until: null, vault_token_hash: null, vault_token_expires_at: null });
  await auditMuse(ctx, account, 'muse_vault_pin_set', {});
  return { ok: true };
}
export async function museVaultUnlock(ctx, account, pin) {
  if (!account.vault_role || account.vault_role === 'none') throw httpError(403, 'VAULT_NO_ACCESS', 'Connor has not granted you vault access.');
  if (!account.vault_pin_hash) throw httpError(409, 'VAULT_NO_PIN', 'Set your vault PIN first (separate from your login password).');
  if (account.vault_locked_until && Date.parse(account.vault_locked_until) > Date.now()) throw httpError(423, 'VAULT_LOCKED_OUT', 'Too many wrong PINs. Try again after ' + account.vault_locked_until + '.');
  if (!(await verifyPin(pin, { pin_salt: account.vault_pin_salt, pin_hash: account.vault_pin_hash }, masterKey()))) {
    const failed = (account.vault_failed_attempts ?? 0) + 1;
    const locked = nextLockout(failed);
    await svc(ctx).entities.MuseAccount.update(account.id, { vault_failed_attempts: failed, vault_locked_until: locked, vault_token_hash: null, vault_token_expires_at: null });
    await auditMuse(ctx, account, 'muse_vault_unlock_failed', { failed_attempts: failed });
    throw httpError(401, 'VAULT_PIN', locked ? 'Wrong PIN. Vault locked for 15 minutes.' : 'Wrong PIN.');
  }
  const token = randomB64(32);
  const expires = new Date(Date.now() + UNLOCK_TTL_MS).toISOString();
  await svc(ctx).entities.MuseAccount.update(account.id, { vault_failed_attempts: 0, vault_locked_until: null, vault_token_hash: await sha256B64(token), vault_token_expires_at: expires });
  await auditMuse(ctx, account, 'muse_vault_unlocked', {});
  return { vault_token: token, expires_at: expires };
}
async function requireMuseVault(ctx, account, vaultToken) {
  const fresh = await svc(ctx).entities.MuseAccount.get(account.id);
  if (!vaultToken || !fresh.vault_token_hash || Date.parse(fresh.vault_token_expires_at ?? 0) < Date.now() || !timingEqual(await sha256B64(vaultToken), fresh.vault_token_hash)) throw httpError(401, 'VAULT_LOCKED', 'Vault is locked. Enter your vault PIN.');
  return fresh;
}
export async function museVaultList(ctx, account, vaultToken) {
  const fresh = await requireMuseVault(ctx, account, vaultToken);
  return items(await svc(ctx).entities.VaultEntry.list('-created_date', 500)).filter((e) => museCanSee(fresh, e)).map(publicEntry);
}
export async function museVaultReveal(ctx, account, vaultToken, id, purpose) {
  const fresh = await requireMuseVault(ctx, account, vaultToken);
  const entry = await svc(ctx).entities.VaultEntry.get(id);
  if (!entry || !museCanSee(fresh, entry)) throw httpError(403, 'FORBIDDEN', 'You do not have access to this vault entry.');
  const password = await decryptSecret(entry, masterKey());
  await svc(ctx).entities.AuditLog.create({ actor_id: 'muse:' + account.id, actor_type: 'agent', actor_label: 'muse:' + account.username, action: purpose === 'copy' ? 'vault_entry_copied' : 'vault_entry_viewed', record_type: 'VaultEntry', record_id: entry.id, after: { service: entry.service, purpose }, timestamp: new Date().toISOString() });
  return { password };
}
export { encryptSecret };

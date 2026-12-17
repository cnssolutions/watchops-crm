import { secrets } from 'base44:runtime';
import { svc, first, crmRole, httpError, audit, actorOf } from '@/lib/crm-core.server';
import { sha256B64, timingEqual } from '@/lib/vault-crypto';

export const masterKey = () => secrets.get('VAULT_MASTER_KEY');

export async function getAccess(ctx, user) {
  return first(await svc(ctx).entities.VaultAccess.filter({ user_id: user.id }, { limit: 1 }));
}
// App admins bootstrap themselves as vault admins on first visit; everyone
// else must be granted by a vault admin (admin revoke sets revoked=true).
export async function ensureAccess(ctx, user) {
  let access = await getAccess(ctx, user);
  if (!access && user.role === 'admin') {
    access = await svc(ctx).entities.VaultAccess.create({ user_id: user.id, email: user.email, vault_role: 'admin', failed_attempts: 0, revoked: false });
    await auditVault(ctx, user, 'vault_access_granted', 'VaultAccess', access.id, { email: user.email, vault_role: 'admin', bootstrap: true });
  }
  return access;
}
export async function requireUnlocked(ctx, user, token) {
  const access = await getAccess(ctx, user);
  if (!access || access.revoked) throw httpError(403, 'VAULT_NO_ACCESS', 'You do not have vault access. Ask a vault admin to grant it.');
  if (!token || !access.unlock_token_hash || !access.unlock_expires_at || Date.parse(access.unlock_expires_at) < Date.now() || !timingEqual(await sha256B64(token), access.unlock_token_hash)) {
    throw httpError(401, 'VAULT_LOCKED', 'Vault is locked. Enter your PIN to unlock.');
  }
  return access;
}
export function assertVaultAdmin(access) {
  if (access.vault_role !== 'admin') throw httpError(403, 'VAULT_ADMIN_ONLY', 'Vault admins only.');
}
export function canSeeEntry(user, access, entry) {
  if (entry.status !== 'active') return false;
  if (access.vault_role === 'admin') return true;
  if ((entry.allowed_user_ids ?? []).includes(user.id)) return true;
  const roles = entry.allowed_roles ?? [];
  return roles.includes(crmRole(user)) || roles.includes(access.vault_role);
}
// Audit never receives passwords, PINs, tokens or ciphertext.
export async function auditVault(ctx, user, action, recordType, recordId, detail) {
  await audit(ctx, actorOf(user), { action, record_type: recordType, record_id: recordId, after: detail });
}
export const publicEntry = (e) => ({ id: e.id, service: e.service, username: e.username ?? '', url: e.url ?? '', category: e.category ?? 'account', notes: e.notes ?? '', allowed_user_ids: e.allowed_user_ids ?? [], allowed_roles: e.allowed_roles ?? [], is_dummy: !!e.is_dummy, status: e.status, updated_date: e.updated_date ?? null });

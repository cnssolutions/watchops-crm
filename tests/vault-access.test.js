import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomB64, sha256B64, encryptSecret } from '../src/lib/vault-crypto.js';

// Exercise the real handlers with an in-memory entity store and dummy key.
// The framework and Base44 platform boundary are replaced only in this test.
const key = randomB64(32);
const stub = (source) => 'data:text/javascript,' + encodeURIComponent(source);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const mock = {
      'base44:runtime': stub('export const secrets = { get: () => ' + JSON.stringify(key) + ' };'),
      '@/lib/auth-middleware': stub('export const requireUser = Symbol("requireUser");'),
      '@tanstack/react-start': stub(`export function createServerFn() {
        let authenticated = false, validator;
        const chain = {
          middleware(m) { authenticated = m.some(x => x === Symbol.for("unused") || x.description === "requireUser"); return chain; },
          validator(v) { validator = v; return chain; },
          handler(fn) { return async ({context, data} = {}) => {
            if (authenticated && !context?.user) throw Object.assign(new Error("Unauthorized"), {status:401});
            return fn({context, data: validator ? validator.parse(data) : data});
          }; }
        };
        return chain;
      }`),
      '@tanstack/react-router': stub('export const createFileRoute = () => (options) => options;'),
    }[specifier];
    if (mock) return next(mock, context);
    if (specifier.startsWith('@/') || specifier.startsWith('./')) {
      const url = specifier.startsWith('@/') ? new URL('../src/' + specifier.slice(2), import.meta.url) : new URL(specifier, context.parentURL);
      if (!existsSync(fileURLToPath(url)) && existsSync(fileURLToPath(url) + '.js')) return next(url.href + '.js', context);
    }
    return next(specifier, context);
  },
});
const command = await import('../src/lib/fns-command.js');
const { Route } = await import('../src/routes/api/public-routes/muse.js');
hooks.deregister();

const admin = { id: 'connor', role: 'admin', email: 'admin@example.invalid' };
const member = { id: 'member', role: 'user', crm_role: 'Marketing' };
const none = { id: 'none', role: 'user' };
function fixture() {
  const state = { VaultAccess: [{ id: 'a', user_id: admin.id, vault_role: 'admin' }, { id: 'm', user_id: member.id, vault_role: 'member', pin_hash: 'legacy', locked_until: '2999-01-01' }], VaultEntry: [], MuseAccount: [], AuditLog: [] };
  const entities = Object.fromEntries(Object.entries(state).map(([name, rows]) => [name, {
    list: async () => rows.slice(),
    filter: async (query) => rows.filter(row => Object.entries(query).every(([k,v]) => row[k] === v)),
    get: async id => rows.find(row => row.id === id),
    create: async data => { const row = { id: name + rows.length, ...data }; rows.push(row); return row; },
    update: async (id, data) => Object.assign(rows.find(row => row.id === id), data),
  }]));
  return { state, context: user => ({ user, getBase44: () => ({ asServiceRole: { entities } }) }) };
}
test('Command role-only access preserves encrypted add, entry permissions, audit and revocation', async () => {
  const { state, context } = fixture();
  const call = (fn, user, data) => fn({ context: context(user), data });
  const payload = { service: 'Dummy', password: 'synthetic-only', allowed_roles: ['Marketing'] };
  const visible = await call(command.saveVaultEntry, admin, payload);
  const privateEntry = await call(command.saveVaultEntry, admin, { ...payload, allowed_roles: [] });
  assert.ok(!('ciphertext' in visible));
  assert.ok(!JSON.stringify(state.VaultEntry).includes(payload.password));
  assert.deepEqual((await call(command.listVaultEntries, member)).map(e => e.id), [visible.id]);
  assert.equal((await call(command.listVaultEntries, admin)).length, 2);
  await assert.rejects(call(command.listVaultEntries, null), { status: 401 });
  await assert.rejects(call(command.listVaultEntries, none), { status: 403 });
  await assert.rejects(call(command.saveVaultEntry, none, payload), { status: 403 });
  await assert.rejects(call(command.revokeVaultEntry, member, { id: visible.id, confirmed: true }), { status: 403 });
  await assert.rejects(call(command.revealVaultEntry, member, { id: privateEntry.id, purpose: 'copy' }), { status: 403 });
  await assert.rejects(call(command.revealVaultEntry, none, { id: visible.id, purpose: 'view' }), { status: 403 });
  for (const purpose of ['view','copy']) assert.equal((await call(command.revealVaultEntry, member, { id: visible.id, purpose })).password, payload.password);
  await call(command.revokeVaultEntry, admin, { id: visible.id, confirmed: true });
  assert.equal(state.VaultEntry[0].ciphertext, '');
  assert.deepEqual(await call(command.listVaultEntries, member), []);
  state.VaultAccess[1].revoked = true;
  await assert.rejects(call(command.listVaultEntries, member), { status: 403 });
  assert.deepEqual(state.AuditLog.map(e => e.action), ['vault_entry_created','vault_entry_created','vault_entry_viewed','vault_entry_copied','vault_entry_revoked']);
  assert.ok(!JSON.stringify(state.AuditLog).includes(payload.password));
});
test('Muse API requires a valid login session and fresh vault role, not legacy unlock fields', async () => {
  const { state, context } = fixture();
  const token = 'dummy-login-session';
  const account = { id: 'michael', username: 'michael', role: 'manager', vault_role: 'member', session_token_hash: await sha256B64(token), session_expires_at: '2999-01-01', vault_locked_until: '2999-01-01' };
  state.MuseAccount.push(account);
  state.VaultEntry.push({ id: 'permitted', status: 'active', service: 'Dummy', allowed_user_ids: ['muse:michael'], ...await encryptSecret('synthetic-only', key) }, { id: 'private', status: 'active', service: 'Private' });
  const call = (action, fields = {}, session = token) => Route.server.handlers.POST({ context: context(), request: new Request('https://example.invalid/api/public-routes/muse', { method: 'POST', headers: { authorization: 'Bearer ' + session, 'content-type': 'application/json' }, body: JSON.stringify({ action, ...fields }) }) });
  assert.equal((await call('vault_list', {}, 'wrong')).status, 401);
  assert.deepEqual((await (await call('vault_list')).json()).map(e => e.id), ['permitted']);
  for (const purpose of ['view','copy']) assert.equal((await (await call('vault_reveal', { id: 'permitted', purpose })).json()).password, 'synthetic-only');
  assert.equal((await call('vault_reveal', { id: 'private', purpose: 'copy' })).status, 403);
  account.vault_role = 'admin';
  assert.equal((await (await call('vault_list')).json()).length, 2);
  account.vault_role = 'none';
  assert.equal((await call('vault_list')).status, 403);
  assert.equal((await call('vault_reveal', { id: 'permitted', purpose: 'copy' })).status, 403);
  account.vault_role = 'admin'; account.revoked = true;
  assert.equal((await call('vault_list')).status, 401);
  assert.deepEqual(state.AuditLog.map(e => e.action), ['vault_entry_viewed','vault_entry_copied']);
  assert.ok(!JSON.stringify(state.AuditLog).includes('synthetic-only'));
});

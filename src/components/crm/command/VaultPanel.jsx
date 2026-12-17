import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/lib/AuthContext';
import { useStaff } from '@/lib/use-staff';
import { getVaultStatus, listVaultEntries, revealVaultEntry, saveVaultEntry, revokeVaultEntry, listVaultAccess, grantVaultAccess, manageVaultAccess, listVaultAudit } from '@/lib/fns-command';

// Revealed passwords stay in component memory and hide after 30 seconds.
export default function VaultPanel() {
  const { user } = useAuth();
  return user ? <AccountVault key={user.id} userId={user.id} /> : null;
}

function AccountVault({ userId }) {
  const { staff } = useStaff();
  const statusFn = useServerFn(getVaultStatus);
  const { data: status, isError: statusError, refetch } = useQuery({ queryKey: ['vault-status', userId], queryFn: () => statusFn(), refetchOnMount: 'always', retry: false });
  const role = status?.has_access ? status.vault_role : null;
  const canAccess = !statusError && !!status?.has_access && !!status?.configured;
  const [revealed, setRevealed] = useState({});
  const [form, setForm] = useState({ service: '', username: '', url: '', password: '', allowed_roles: '' });
  const [grant, setGrant] = useState({ user_id: '', vault_role: 'member' });
  const [busy, setBusy] = useState(false);
  const fns = { list: useServerFn(listVaultEntries), reveal: useServerFn(revealVaultEntry), save: useServerFn(saveVaultEntry), revokeEntry: useServerFn(revokeVaultEntry), listAccess: useServerFn(listVaultAccess), grantAccess: useServerFn(grantVaultAccess), manage: useServerFn(manageVaultAccess), audit: useServerFn(listVaultAudit) };
  const entriesQuery = useQuery({ queryKey: ['vault-entries', userId], queryFn: () => fns.list(), enabled: canAccess, retry: false, gcTime: 0 });
  const accessQuery = useQuery({ queryKey: ['vault-access', userId], queryFn: () => fns.listAccess(), enabled: canAccess && role === 'admin', retry: false, gcTime: 0 });
  const auditQuery = useQuery({ queryKey: ['vault-audit', userId], queryFn: () => fns.audit(), enabled: canAccess && role === 'admin', retry: false, gcTime: 0 });
  const entries = entriesQuery.isError ? [] : entriesQuery.data ?? [];
  const accessList = accessQuery.isError ? [] : accessQuery.data ?? [];
  const auditRows = auditQuery.isError ? [] : auditQuery.data ?? [];
  async function run(fn, success) {
    setBusy(true);
    try { const r = await fn(); if (success) toast.success(success); return r; }
    catch (e) { toast.error(e?.message || 'Something went wrong'); return null; }
    finally { setBusy(false); }
  }
  async function refreshEntries() {
    const next = await refetch();
    setRevealed({});
    if (!next.data?.has_access) return;
    await entriesQuery.refetch();
    if (next.data.vault_role === 'admin') await Promise.all([accessQuery.refetch(), auditQuery.refetch()]);
  }
  async function reveal(entry, purpose) {
    const r = await run(() => fns.reveal({ data: { id: entry.id, purpose } }));
    if (!r) return;
    if (purpose === 'copy') { await navigator.clipboard.writeText(r.password); toast.success('Copied (audited). Paste it now; clipboard is not cleared automatically.'); }
    else { setRevealed((v) => ({ ...v, [entry.id]: r.password })); setTimeout(() => setRevealed((v) => ({ ...v, [entry.id]: undefined })), 30000); }
    if (role === 'admin') await auditQuery.refetch();
  }
  async function addEntry(dummy) {
    const payload = dummy
      ? { service: 'DUMMY TEST ENTRY - delete after testing', username: 'dummy@example.invalid', password: 'dummy-not-a-real-password', is_dummy: true, allowed_roles: [], allowed_user_ids: [] }
      : { service: form.service, username: form.username || undefined, url: form.url || undefined, password: form.password, allowed_roles: form.allowed_roles.split(',').map((s) => s.trim()).filter(Boolean), allowed_user_ids: [] };
    const r = await run(() => fns.save({ data: payload }), dummy ? 'Dummy entry created. View/copy it to test, then revoke it.' : 'Entry saved encrypted.');
    if (r) { setForm({ service: '', username: '', url: '', password: '', allowed_roles: '' }); refreshEntries(); }
  }

  if (statusError) return <p role='alert'>Unable to load vault access. <Button onClick={() => refetch()}>Retry</Button></p>;
  if (!status) return <p className='text-sm text-muted-foreground'>Loading vault…</p>;
  return (
    <div className='space-y-4'>
      <div className='rounded-2xl bg-secondary p-5'>
        <div className='flex flex-wrap items-center gap-2'><h2 className='text-xl font-semibold'>Password vault</h2>{status.vault_role && <Badge variant='outline'>Your vault role: {status.vault_role}</Badge>}</div>
        <p className='mt-2 text-sm text-muted-foreground'>Access is based on your signed-in account and vault role. Passwords are encrypted at rest (AES-256-GCM), never shown in lists, and every view/copy is audit-logged. Do not add real passwords until the dummy-entry test passes.</p>
        {!status.configured && <p className='mt-3 rounded-xl bg-amber-100 p-3 text-sm text-amber-900'><strong>One-time admin setup needed:</strong> in Base44, open this app Settings &gt; Secrets and add <code>VAULT_MASTER_KEY</code> = 32 random bytes in base64 (for example generate one in a password manager). Keep a backup of it outside the app: without it, vault entries cannot be decrypted. The vault stays disabled until then. Never put the key in GitHub, chat or this CRM.</p>}
        {!status.has_access && <p className='mt-3 text-sm'>You do not have vault access yet. A vault admin must grant it (app admins are vault admins automatically).</p>}
      </div>

      {canAccess && (
        <div className='rounded-2xl border bg-white p-5'>
          <h3 className='font-semibold'>Entries you can access ({entries.length})</h3>
          <div className='mt-3 space-y-2'>
            {entriesQuery.isPending && <p className='text-sm'>Loading entries…</p>}{entriesQuery.isError && <p role='alert'>Unable to load entries. <Button onClick={() => refreshEntries()}>Retry</Button></p>}{entriesQuery.isSuccess && entries.length === 0 && <p className='text-sm text-muted-foreground'>No entries yet.{role === 'admin' ? ' Add the dummy test entry first.' : ''}</p>}
            {entries.map((e) => (
              <div key={e.id} className='flex flex-wrap items-center gap-2 rounded-xl bg-secondary/60 p-3 text-sm'>
                <span className='font-medium'>{e.service}</span>{e.is_dummy && <Badge variant='destructive'>DUMMY</Badge>}
                <span className='text-muted-foreground'>{e.username}</span>
                {e.url && <a className='underline' href={e.url} target='_blank' rel='noreferrer'>Open site</a>}
                {revealed[e.id] ? <code className='rounded bg-white px-2 py-1'>{revealed[e.id]}</code> : <span className='text-muted-foreground'>••••••••</span>}
                <span className='ml-auto flex gap-2'><Button size='sm' variant='outline' onClick={() => reveal(e, 'view')}>View</Button><Button size='sm' variant='outline' onClick={() => reveal(e, 'copy')}>Copy</Button>{role === 'admin' && <Button size='sm' variant='destructive' onClick={async () => { if (confirm('Revoke and wipe this entry?')) { await run(() => fns.revokeEntry({ data: { id: e.id, confirmed: true } }), 'Entry revoked and wiped.'); refreshEntries(); } }}>Revoke</Button>}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {canAccess && role === 'admin' && (
        <>
          <div className='rounded-2xl border bg-white p-5 space-y-3'>
            <h3 className='font-semibold'>Admin: add entry</h3>
            <div className='grid gap-2 md:grid-cols-2'>
              <Input placeholder='Service (e.g. Instagram - The Watch Offer)' value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })} />
              <Input placeholder='Username / email' value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
              <Input placeholder='Login URL (https://…)' value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
              <Input type='password' autoComplete='new-password' placeholder='Password (encrypted on save)' value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <Input placeholder='Allowed CRM roles, comma separated (blank = admins only)' value={form.allowed_roles} onChange={(e) => setForm({ ...form, allowed_roles: e.target.value })} className='md:col-span-2' />
            </div>
            <div className='flex flex-wrap gap-2'><Button disabled={busy || !form.service || !form.password} onClick={() => addEntry(false)}>Save encrypted entry</Button><Button variant='outline' disabled={busy} onClick={() => addEntry(true)}>Add dummy test entry</Button></div>
          </div>
          <div className='rounded-2xl border bg-white p-5 space-y-3'>
            <h3 className='font-semibold'>Admin: who has vault access</h3>
            <div className='flex flex-wrap gap-2'>
              <select className='h-10 rounded-md border bg-white px-2 text-sm' value={grant.user_id} onChange={(e) => setGrant({ ...grant, user_id: e.target.value })}><option value=''>Choose staff member…</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.email})</option>)}</select>
              <select className='h-10 rounded-md border bg-white px-2 text-sm' value={grant.vault_role} onChange={(e) => setGrant({ ...grant, vault_role: e.target.value })}><option value='member'>Member (view/copy allowed entries)</option><option value='admin'>Vault admin</option></select>
              <Button disabled={busy || !grant.user_id} onClick={async () => { await run(() => fns.grantAccess({ data: { ...grant } }), 'Access granted for their signed-in account.'); refreshEntries(); }}>Grant</Button>
            </div>
            {accessList.map((a) => (
              <div key={a.id} className='flex flex-wrap items-center gap-2 rounded-xl bg-secondary/60 p-3 text-sm'><span className='font-medium'>{a.email}</span><Badge variant='outline'>{a.vault_role}</Badge><span className='text-muted-foreground'>{a.revoked ? 'Revoked' : 'Active'}</span>
                <span className='ml-auto flex gap-2'>{!a.revoked && <Button size='sm' variant='destructive' onClick={async () => { if (confirm('Revoke vault access for ' + a.email + '?')) { await run(() => fns.manage({ data: { access_id: a.id, action: 'revoke' } }), 'Access revoked.'); refreshEntries(); } }}>Revoke</Button>}</span></div>
            ))}
          </div>
          <div className='rounded-2xl border bg-white p-5'>
            <h3 className='font-semibold'>Vault audit log (view / copy / add / revoke / admin)</h3>
            <div className='mt-2 space-y-1 text-sm'>{auditRows.slice(0, 50).map((a) => <div key={a.id} className='flex flex-wrap gap-2 border-b py-1'><span className='text-muted-foreground'>{a.timestamp}</span><span className='font-medium'>{a.action}</span><span>{a.actor_label}</span><span className='text-muted-foreground'>{a.detail?.service || a.detail?.email || ''}</span></div>)}{auditRows.length === 0 && <p className='text-muted-foreground'>No vault activity yet.</p>}</div>
          </div>
        </>
      )}
    </div>
  );
}

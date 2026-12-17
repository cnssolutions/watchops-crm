import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { COMMAND_POLL_MS } from '@/lib/command-refresh';
import { listMuseAccounts, createMuseAccount, regenerateMuseInvite, manageMuseAccount } from '@/lib/fns-command';

const ROLES = ['manager', 'outreach', 'creative', 'posting', 'admin'];
// Connor (Base44 admin) creates Muse-account logins here. Invite codes are
// shown once to copy and hand to that account; only their hash is stored.
// Muse accounts then log in at /muse-login with username + their own
// password - no Base44 account or invite needed.
export default function MuseAccountsPanel() {
  const listFn = useServerFn(listMuseAccounts);
  const createFn = useServerFn(createMuseAccount);
  const regenFn = useServerFn(regenerateMuseInvite);
  const manageFn = useServerFn(manageMuseAccount);
  const { data: accounts = [], refetch, error, isRefetchError } = useQuery({ queryKey: ['muse-accounts'], queryFn: () => listFn(), retry: false, refetchInterval: COMMAND_POLL_MS, refetchIntervalInBackground: false, refetchOnWindowFocus: 'always' });
  const [f, setF] = useState({ username: '', display_name: '', email: '', role: 'outreach', lanes: '', vault_role: 'none' });
  const [shownCode, setShownCode] = useState(null);
  const [busy, setBusy] = useState(false);
  async function run(fn, success) { setBusy(true); try { const r = await fn(); if (success) toast.success(success); refetch(); return r; } catch (e) { toast.error(e?.message || 'Something went wrong'); return null; } finally { setBusy(false); } }
  if (error && !isRefetchError) return <p className='rounded-2xl bg-secondary p-5 text-sm'>Muse account admin is for the app admin (Connor) signed in through Base44.</p>;
  return (
    <div className='space-y-4'>
      <div className='rounded-2xl bg-secondary p-5 text-sm'>
        <h3 className='font-semibold'>Muse account logins (no Base44 invite needed)</h3>
        <p className='mt-1 text-muted-foreground'>Create an account, copy its one-time invite code, and hand it to that Muse account. They go to <strong>/muse-login</strong>, choose "First time - redeem invite code", enter username + code, and set their own password. Codes expire in 7 days and are shown only once here. Vault access is separate: set a vault role, then they set a separate vault PIN.</p>
        {shownCode && <div className='mt-3 rounded-xl bg-white p-3'><div className='text-xs text-muted-foreground'>Invite code for {shownCode.username} - copy now, shown once:</div><div className='mt-1 flex items-center gap-2'><code className='text-lg font-semibold'>{shownCode.invite_code}</code><Button size='sm' onClick={() => { navigator.clipboard.writeText(shownCode.invite_code); toast.success('Invite code copied.'); }}>Copy</Button><Button size='sm' variant='outline' onClick={() => setShownCode(null)}>Hide</Button></div></div>}
      </div>
      <div className='rounded-2xl border bg-white p-5 space-y-3'>
        <h3 className='font-semibold'>Create Muse account</h3>
        <div className='grid gap-2 md:grid-cols-3'>
          <Input placeholder='Username (e.g. their email)' value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
          <Input placeholder='Display name' value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} />
          <Input placeholder='Email (optional)' value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <select className='h-10 rounded-md border bg-white px-2 text-sm' value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{r}</option>)}</select>
          <Input placeholder='Lanes, comma separated (eBay, Facebook, posting…)' value={f.lanes} onChange={(e) => setF({ ...f, lanes: e.target.value })} />
          <select className='h-10 rounded-md border bg-white px-2 text-sm' value={f.vault_role} onChange={(e) => setF({ ...f, vault_role: e.target.value })}><option value='none'>Vault: no access</option><option value='member'>Vault: member</option><option value='admin'>Vault: admin</option></select>
        </div>
        <Button disabled={busy || !f.username.trim() || !f.display_name.trim()} onClick={async () => { const r = await run(() => createFn({ data: { username: f.username, display_name: f.display_name, email: f.email || undefined, role: f.role, lanes: f.lanes.split(',').map((s) => s.trim()).filter(Boolean), vault_role: f.vault_role } }), 'Account created. Copy the invite code now.'); if (r) { setShownCode({ username: r.account.username, invite_code: r.invite_code }); setF({ username: '', display_name: '', email: '', role: 'outreach', lanes: '', vault_role: 'none' }); } }}>Create + generate invite code</Button>
      </div>
      <div className='rounded-2xl border bg-white p-5 space-y-2'>
        <h3 className='font-semibold'>Accounts ({accounts.length})</h3>
        {accounts.map((a) => (
          <div key={a.id} className='rounded-xl bg-secondary/60 p-3 text-sm'>
            <div className='flex flex-wrap items-center gap-2'><span className='font-medium'>{a.display_name}</span><span className='text-muted-foreground'>{a.username}</span><Badge variant='outline'>{a.role}</Badge>{(a.lanes ?? []).map((l) => <Badge key={l} variant='outline'>{l}</Badge>)}<Badge variant='outline'>vault: {a.vault_role}</Badge><span className='text-muted-foreground'>{a.revoked ? 'Revoked' : a.password_set ? 'Password set' : 'Waiting for invite redemption'}{a.last_login_at ? ' · last login ' + new Date(a.last_login_at).toLocaleString() : ''}</span></div>
            <div className='mt-2 flex flex-wrap items-center gap-2'>
              <select className='h-9 rounded-md border bg-white px-2 text-sm' value={a.role} onChange={(e) => run(() => manageFn({ data: { id: a.id, action: 'clear_lockout', role: e.target.value } }), 'Role updated.')} >{ROLES.map((r) => <option key={r} value={r}>{r}</option>)}</select>
              <select className='h-9 rounded-md border bg-white px-2 text-sm' value={a.vault_role} onChange={(e) => run(() => manageFn({ data: { id: a.id, action: 'clear_lockout', vault_role: e.target.value } }), 'Vault role updated.')}><option value='none'>Vault none</option><option value='member'>Vault member</option><option value='admin'>Vault admin</option></select>
              <Button size='sm' variant='outline' disabled={busy || a.revoked} onClick={async () => { const r = await run(() => regenFn({ data: { id: a.id } }), 'New invite code generated. Copy it now.'); if (r) setShownCode(r); }}>Generate invite / reset code</Button>
              <Button size='sm' variant='outline' onClick={() => run(() => manageFn({ data: { id: a.id, action: 'clear_lockout' } }), 'Lockout cleared.')}>Clear lockout</Button>
              <Button size='sm' variant='outline' onClick={() => run(() => manageFn({ data: { id: a.id, action: 'reset_vault_pin' } }), 'Vault PIN reset.')}>Reset vault PIN</Button>
              {a.revoked ? <Button size='sm' onClick={() => run(() => manageFn({ data: { id: a.id, action: 'reactivate' } }), 'Reactivated.')}>Reactivate</Button> : <Button size='sm' variant='destructive' onClick={() => { if (confirm('Revoke login for ' + a.username + '?')) run(() => manageFn({ data: { id: a.id, action: 'revoke' } }), 'Revoked.'); }}>Revoke</Button>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

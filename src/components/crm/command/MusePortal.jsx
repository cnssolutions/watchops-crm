import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { commandForm, FilePicker, RecordFiles, RecordUpload, PeopleRoles, CommandAssetLibrary } from './CommandFiles';
import { personName } from '@/lib/command-people';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { PLAYBOOKS, TASK_CATEGORIES } from '@/lib/playbooks';
import { startCommandPolling } from '@/lib/command-refresh';
import { useCommandUnread } from '@/lib/use-command-unread';

const MuseHQ = lazy(() => import('./MuseHQ'));
const KEY = 'muse_session_token';
async function api(action, body = {}, token, signal) {
  const res = await fetch('/api/public-routes/muse', { method: 'POST', signal, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify({ action, ...body }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), { status: res.status });
  return data;
}
const catLabel = (c) => TASK_CATEGORIES.find(([k]) => k === c)?.[1] ?? c;

// Muse-account portal: username + password login (no Base44 account).
// Queue-only posting, cold outreach paused, role-based vault access.
export default function MusePortal() {
  const [token, setToken] = useState(() => (typeof window === 'undefined' ? null : localStorage.getItem(KEY)));
  const [mode, setMode] = useState('login');
  const [cred, setCred] = useState({ username: '', password: '', code: '' });
  const formRef = useRef(null);
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('queue');
  const [hqStale, setHqStale] = useState(false);
  const [activity, setActivity] = useState({state:'available', task_id:''});
  const [task, setTask] = useState({ title: '', category: 'posting', description: '', assignee_id: '' });
  const [msg, setMsg] = useState('');
  const [chatFile, setChatFile] = useState(null);
  const [chatUploading, setChatUploading] = useState(false);
  const [post, setPost] = useState({ brand_id: '', title: '', platform: 'Instagram', caption: '', scheduled_at: '', owner_id: '' });
  const [vault, setVault] = useState({ status: null, entries: [], revealed: {}, error: null });
  const [busy, setBusy] = useState(false);
  async function run(fn, success) { setBusy(true); try { const r = await fn(); if (success) toast.success(success); return r; } catch (e) { toast.error(e.message); if (/Session expired|Log in/.test(e.message)) { poller.current?.stop(); localStorage.removeItem(KEY); setToken(null); setData(null); } return null; } finally { setBusy(false); } }
  const poller = useRef(null);
  const unread = useCommandUnread(data?.messages, tab === 'chat', data?.account?.id ? 'muse:' + data.account.id : undefined);
  function load() { return poller.current?.refresh(); }
  async function upload(form) {
    const res = await fetch('/api/public-routes/muse', { method: 'POST', headers: { authorization: 'Bearer ' + token }, body: form });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) { poller.current?.stop(); localStorage.removeItem(KEY); setToken(null); setData(null); }
      throw new Error(result.error || 'Upload failed.');
    }
    await load();
    toast.success('File uploaded.');
    return result;
  }
  const openFile = (fields) => api('file_link', fields, token);
  useEffect(() => {
    if (!token) return;
    let loaded = false;
    let notified = false;
    const polling = startCommandPolling({
      document,
      fetchData: (signal) => api('command', {}, token, signal),
      onData: (d) => { loaded = true; notified = false; setHqStale(false); setData(d); },
      onError: (e) => {
        setHqStale(true);
        if (e.status === 401 || /Session expired|Log in/.test(e.message)) {
          polling.stop();
          localStorage.removeItem(KEY);
          setToken(null);
          setData(null);
          toast.error(e.message);
        } else if (!loaded && !notified) {
          notified = true;
          toast.error('Could not load Command Center. Retrying automatically.');
        }
      },
    });
    poller.current = polling;
    return () => { polling.stop(); poller.current = null; };
  }, [token]);
  useEffect(() => {
    setVault({ status: null, entries: [], revealed: {}, error: null });
    if (!token || tab !== 'vault') return;
    const controller = new AbortController();
    const loadVault = async () => {
      try {
        const status = await api('vault_status', {}, token, controller.signal);
        const entries = status.configured && ['admin', 'member'].includes(status.vault_role)
          ? await api('vault_list', {}, token, controller.signal) : [];
        if (!controller.signal.aborted) setVault({ status, entries, revealed: {}, error: null });
      } catch (e) {
        if (!controller.signal.aborted) setVault({ status: null, entries: [], revealed: {}, error: e.message });
      }
    };
    loadVault();
    return () => controller.abort();
  }, [token, tab, data?.account?.vault_role]);

  // Password managers can set DOM values without dispatching React input events.
  // Keep the fields uncontrolled so unrelated renders never erase autofilled values.
  function syncCred() {
    const form = formRef.current;
    if (!form) return;
    const fields = new FormData(form);
    const next = { username: String(fields.get('username') ?? ''), password: String(fields.get('password') ?? ''), code: String(fields.get('code') ?? '') };
    setCred((prev) => prev.username === next.username && prev.password === next.password && prev.code === next.code ? prev : next);
  }
  useEffect(() => {
    if (token) return;
    syncCred();
    const interval = setInterval(syncCred, 200);
    return () => clearInterval(interval);
  }, [token, mode]);
  async function submitCred(event) {
    event.preventDefault();
    if (busy) return;
    // Read live form values at submission, even before the next polling tick.
    const fields = new FormData(event.currentTarget);
    const username = String(fields.get('username') ?? '');
    const password = String(fields.get('password') ?? '');
    const code = String(fields.get('code') ?? '');
    if (!username.trim() || !password || (mode === 'redeem' && !code.trim())) return;
    const r = await run(() => mode === 'login' ? api('login', { username, password }) : api('redeem', { username, code, password }), mode === 'login' ? 'Logged in.' : 'Password set and logged in.');
    if (r) { formRef.current?.reset(); localStorage.setItem(KEY, r.token); setToken(r.token); setCred({ username: '', password: '', code: '' }); }
  }
  if (token && !data) return (
    <div className='mx-auto max-w-md space-y-3 p-6'>
      <h1 className='text-3xl font-bold'>Command Center</h1>
      <p role='status' className='text-sm text-muted-foreground'>Loading Command Center… Retrying automatically if the connection is unavailable.</p>
      <Button variant='outline' onClick={() => load()}>Retry now</Button>
      <Button variant='outline' onClick={async () => { poller.current?.stop(); await run(() => api('logout', {}, token)); localStorage.removeItem(KEY); setToken(null); setData(null); }}>Log out</Button>
    </div>
  );
  if (!token) return (
    <div className='mx-auto max-w-md p-6'>
      <h1 className='text-3xl font-bold'>Muse login</h1>
      <p className='mt-2 text-sm text-muted-foreground'>Command Center for Muse accounts. No Base44 account or invite needed - use the username Connor gave you. Production cold outreach is paused; nothing publishes without Connor approval.</p>
      <div className='mt-4 flex gap-2'><Button size='sm' variant={mode === 'login' ? 'default' : 'outline'} onClick={() => setMode('login')}>Log in</Button><Button size='sm' variant={mode === 'redeem' ? 'default' : 'outline'} onClick={() => setMode('redeem')}>First time - redeem invite code</Button></div>
      <form key={mode} ref={formRef} onSubmit={submitCred} onChange={syncCred} className='mt-4 space-y-3 rounded-2xl border bg-white p-5'>
        <Input name='username' required placeholder='Username (your Muse email)' autoComplete='username' />
        {mode === 'redeem' && <Input name='code' type='text' required autoComplete='one-time-code' placeholder='One-time invite code from Connor' />}
        <Input name='password' type='password' required placeholder={mode === 'redeem' ? 'Set your password (10+ characters)' : 'Password'} autoComplete={mode === 'redeem' ? 'new-password' : 'current-password'} />
        <Button type='submit' className='w-full' disabled={busy || !cred.username || !cred.password || (mode === 'redeem' && !cred.code)}>{mode === 'login' ? 'Log in' : 'Set password and log in'}</Button>
        <p className='text-xs text-muted-foreground'>5 failed logins locks the account for 15 minutes. Forgot your password? Ask Connor for a new invite/reset code.</p>
      </form>
    </div>
  );
  const a = data.account;
  const people = data.people ?? [];
  const neededStatus = {working:'in_progress',reviewing:'review',blocked:'blocked'}[activity.state];
  const reportingTasks = neededStatus ? data.tasks.filter(t => t.status===neededStatus && (t.assignee_id==='muse:'+a.id || (activity.state==='reviewing' && ['manager','admin'].includes(a.role)))) : [];
  const ownActivity = people.find(p=>p.id==='muse:'+a.id)?.activity;

  return (
    <div className='mx-auto max-w-6xl p-4 md:p-8'>
      <div className='flex flex-wrap items-center gap-3'><div><h1 className='text-3xl font-bold'>Command Center</h1><p className='text-sm text-muted-foreground'>{a.display_name} · {a.username}</p></div><Badge>{a.role}</Badge>{(a.lanes ?? []).map((l) => <Badge key={l} variant='outline'>{l}</Badge>)}<Button className='ml-auto' variant='outline' onClick={async () => { poller.current?.stop(); await run(() => api('logout', {}, token)); localStorage.removeItem(KEY); setToken(null); setData(null); }}>Log out</Button></div>
      <div className='mt-4 flex flex-wrap gap-2'>{[['hq', 'Muse HQ'], ['queue', 'Task queue'], ['posting', 'Posting pipeline'], ['chat', 'Chat / notes'], ['playbooks', 'Playbooks & roles'], ['vault', 'Vault']].map(([k, l]) => <Button key={k} size='sm' variant={tab === k ? 'default' : 'outline'} onClick={() => setTab(k)}>{l}{k === 'chat' && unread > 0 && <Badge aria-label={unread + ' new messages'} variant='destructive' className='ml-1'>{unread} new</Badge>}</Button>)}</div>

      {tab === 'hq' && <div className='mt-4 space-y-3'>
        <section className='rounded-xl border bg-white p-4'>
          <h2 className='font-semibold'>Report my activity</h2>
          <p className='mt-1 text-xs text-muted-foreground'>Check in only when you are actually available or performing a task. Working, reviewing and blocked require a matching CRM task. Status expires after 20 minutes. No automatic check-ins.</p>
          {ownActivity?.at && <p className='mt-2 text-xs text-muted-foreground'>Last report: {ownActivity.state?.replace('_',' ')} · {new Date(ownActivity.at).toLocaleString()}</p>}
          <div className='mt-3 flex flex-wrap gap-2'>
            <select aria-label='My activity status' className='h-10 rounded-md border bg-white px-2 text-sm' value={activity.state} onChange={e=>setActivity({state:e.target.value,task_id:''})}>{[['available','Available / standing by'],['working','Working on task'],['reviewing','Reviewing task'],['blocked','Blocked'],['off_duty','Off duty']].map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
            {neededStatus&&<select aria-label='Activity task' className='h-10 max-w-full rounded-md border bg-white px-2 text-sm' value={activity.task_id} onChange={e=>setActivity(v=>({...v,task_id:e.target.value}))}><option value=''>Choose matching task…</option>{reportingTasks.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select>}
            <Button disabled={busy || (neededStatus && !reportingTasks.some(t=>t.id===activity.task_id))} onClick={async()=>{if(await run(()=>api('report_activity',{state:activity.state,...(neededStatus?{task_id:activity.task_id}:{})},token),'Activity reported.'))await load();}}>Report activity</Button>
          </div>
          {neededStatus&&!reportingTasks.length&&<p className='mt-2 text-xs text-amber-700'>No matching task. Update your actual task in the Task queue first, or report Available.</p>}
        </section>
        <Suspense fallback={<p className='text-sm text-muted-foreground'>Loading headquarters…</p>}><MuseHQ data={data} isStale={hqStale} onOpenQueue={(id) => { setTask(t => t.title || t.description ? t : {...t, assignee_id:id}); setTab('queue'); }} onOpenChat={() => setTab('chat')} /></Suspense></div>}

      {tab === 'queue' && <div className='mt-4 space-y-4'>
        <div className='rounded-2xl border bg-white p-5 space-y-3'><h3 className='font-semibold'>New task</h3><div className='flex flex-wrap gap-2'><Input placeholder='Task title' value={task.title} onChange={(e) => setTask({ ...task, title: e.target.value })} className='max-w-md' /><select className='h-10 rounded-md border bg-white px-2 text-sm' value={task.category} onChange={(e) => setTask({ ...task, category: e.target.value })}>{TASK_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><select aria-label='Assign to' className='h-10 rounded-md border bg-white px-2 text-sm' value={task.assignee_id} onChange={(e) => setTask({ ...task, assignee_id: e.target.value })}><option value=''>Assign to…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name} - {p.crm_role}</option>)}</select></div><Textarea placeholder='Brief / handoff notes' value={task.description} onChange={(e) => setTask({ ...task, description: e.target.value })} /><Button disabled={!task.title.trim()} onClick={async () => { if (await run(() => api('save_task', task, token), 'Task queued.')) { setTask({ title: '', category: 'posting', description: '', assignee_id: '' }); load(); } }}>Add to queue</Button></div>
        <div className='grid gap-4 md:grid-cols-3'>{['queue', 'in_progress', 'review', 'approved', 'blocked', 'done'].map((status) => <div key={status} className='rounded-2xl border bg-white p-4 space-y-2'><h3 className='font-semibold capitalize'>{status.replace('_', ' ')} ({data.tasks.filter((t) => t.status === status).length})</h3>{data.tasks.filter((t) => t.status === status).map((t) => <div key={t.id} className='rounded-xl bg-secondary/60 p-3 text-sm'><div className='font-medium'>{t.title}</div><Badge variant='outline'>{catLabel(t.category)}</Badge>{t.assignee_id && <Badge variant='outline'>{personName(people, t.assignee_id, t.assignee_label || 'Former team member')}</Badge>}{t.description && <p className='mt-1 line-clamp-3 text-muted-foreground'>{t.description}</p>}{t.file_url?.startsWith('https://') && <a className='underline' href={t.file_url} target='_blank' rel='noreferrer'>Open file</a>}<RecordUpload record={t} kind='task' upload={upload} openFile={openFile} /><div className='mt-2 flex flex-wrap gap-1'>{['queue', 'in_progress', 'review', 'done', 'blocked'].filter((s) => s !== status).map((s) => <Button key={s} size='sm' variant='outline' onClick={async () => { await run(() => api('save_task', { id: t.id, title: t.title, category: t.category, status: s }, token)); load(); }}>{s.replace('_', ' ')}</Button>)}</div></div>)}</div>)}</div>
      </div>}

      {tab === 'posting' && <div className='mt-4 space-y-4'>
        <div className='rounded-2xl bg-amber-100 p-4 text-sm text-amber-900'><strong>Queue only.</strong> Draft, review and approve here. Nothing publishes or is scheduled on Facebook/Instagram without Connor approval.</div>
        <div className='rounded-2xl border bg-white p-5 space-y-3'><h3 className='font-semibold'>Queue a scheduled post</h3><div className='grid gap-2 md:grid-cols-4'><select className='h-10 rounded-md border bg-white px-2 text-sm' value={post.brand_id} onChange={(e) => setPost({ ...post, brand_id: e.target.value })}><option value=''>Brand…</option>{data.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select><select className='h-10 rounded-md border bg-white px-2 text-sm' value={post.platform} onChange={(e) => setPost({ ...post, platform: e.target.value })}>{['Instagram', 'Facebook', 'TikTok', 'YouTube Shorts', 'YouTube', 'LinkedIn', 'Other'].map((p) => <option key={p}>{p}</option>)}</select><Input type='datetime-local' value={post.scheduled_at} onChange={(e) => setPost({ ...post, scheduled_at: e.target.value })} /><Input placeholder='Post title / hook' value={post.title} onChange={(e) => setPost({ ...post, title: e.target.value })} /><select aria-label='Owner' className='h-10 rounded-md border bg-white px-2 text-sm' value={post.owner_id} onChange={(e) => setPost({ ...post, owner_id: e.target.value })}><option value=''>Owner (me by default)…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name} - {p.crm_role}</option>)}</select></div><Textarea placeholder='Caption draft' value={post.caption} onChange={(e) => setPost({ ...post, caption: e.target.value })} /><Button disabled={!post.brand_id || !post.title.trim()} onClick={async () => { if (await run(() => api('queue_post', { ...post, caption: post.caption || undefined, scheduled_at: post.scheduled_at ? new Date(post.scheduled_at).toISOString() : undefined }, token), 'Post queued as draft.')) { setPost({ ...post, title: '', caption: '', scheduled_at: '' }); load(); } }}>Add to queue (draft)</Button></div>
        <div className='rounded-2xl border bg-white p-5 space-y-2'><h3 className='font-semibold'>Scheduler queue ({data.posting_queue.length})</h3>{data.posting_queue.map((p) => <div key={p.id} className='rounded-xl bg-secondary/60 p-3 text-sm'><span className='font-medium'>{p.title}</span> <Badge variant='outline'>{p.platform}</Badge> <Badge>{p.status}</Badge>{p.owner_id && <Badge variant='outline'>{personName(people, p.owner_id, 'Former team member')}</Badge>} <span className='text-muted-foreground'>{p.scheduled_at ? new Date(p.scheduled_at).toLocaleString() : 'No date'}</span><div className='mt-2 flex gap-2'>{p.status === 'draft' && <Button size='sm' onClick={async () => { await run(() => api('transition_post', { id: p.id, to: 'in_review' }, token)); load(); }}>Send to review</Button>}{p.status === 'in_review' && <Button size='sm' onClick={async () => { await run(() => api('transition_post', { id: p.id, to: 'approved' }, token), 'Approved.'); load(); }}>Approve (manager)</Button>}{p.status === 'approved' && <Button size='sm' variant='outline' onClick={async () => { await run(() => api('transition_post', { id: p.id, to: 'scheduled' }, token)); load(); }}>Scheduled queue</Button>}</div></div>)}</div>
        <CommandAssetLibrary assets={data.asset_library} brands={data.brands} upload={upload} openFile={openFile} />
      </div>}

      {tab === 'chat' && <div className='mt-4 space-y-4'>
        <div className='rounded-2xl border bg-white p-5 space-y-3'><Textarea placeholder='Message for the team. No passwords here - use the Vault.' value={msg} onChange={(e) => setMsg(e.target.value)} />
          <FilePicker file={chatFile} setFile={setChatFile} disabled={chatUploading} />
          <Button disabled={(!msg.trim() && !chatFile) || chatUploading || busy} onClick={async () => {
            if (!chatFile) { if (await run(() => api('post_message', { body: msg }, token), 'Posted.')) { setMsg((current) => current === msg ? '' : current); load(); } return; }
            setChatUploading(true);
            try { await upload(commandForm({ kind: 'message', body: msg, message_kind: 'chat' }, chatFile)); setChatFile(null); setMsg((current) => current === msg ? '' : current); }
            catch (e) { toast.error(e.message || 'Upload failed.'); }
            finally { setChatUploading(false); }
          }}>{chatUploading ? 'Uploading…' : 'Post'}</Button></div>
        {data.messages.slice().reverse().map((m) => <div key={m.id} className='rounded-2xl border bg-white p-4 text-sm'><span className='font-medium'>{m.author_label}</span><p className='mt-1 whitespace-pre-wrap'>{m.body}</p>{m.file_url?.startsWith('https://') && <a className='underline' href={m.file_url} target='_blank' rel='noreferrer'>{m.file_name || 'Open file'}</a>}<RecordFiles record={m} kind='message' openFile={openFile} /></div>)}
      </div>}

      {tab === 'playbooks' && <div className='mt-4 space-y-4'><PeopleRoles people={people} />{PLAYBOOKS.map((p) => <div key={p.id} className='rounded-2xl border bg-white p-5'><h3 className='font-semibold'>{p.title}</h3><ol className='mt-2 list-decimal space-y-1 pl-5 text-sm'>{p.steps.map((s) => <li key={s}>{s}</li>)}</ol></div>)}</div>}

      {tab === 'vault' && <div className='mt-4 rounded-2xl border bg-white p-5 space-y-3'>
        <h3 className='font-semibold'>Vault</h3>
        <p className='text-sm text-muted-foreground'>Access is based on your signed-in account and vault role. Every view and copy is audit-logged.</p>
        {vault.error ? <p role='alert'>{vault.error}</p> : !vault.status ? <p className='text-sm text-muted-foreground'>Loading…</p> : !['admin', 'member'].includes(vault.status.vault_role) ? <p className='text-sm'>Connor has not granted you vault access yet.</p> : !vault.status.configured ? <p className='text-sm'>Vault is not configured yet (Connor must set the master key secret). No real passwords until the dummy test passes.</p> : <div className='space-y-2'>
          {vault.entries.map((e) => <div key={e.id} className='flex flex-wrap items-center gap-2 rounded-xl bg-secondary/60 p-3 text-sm'><span className='font-medium'>{e.service}</span><span className='text-muted-foreground'>{e.username}</span>{vault.revealed[e.id] ? <code>{vault.revealed[e.id]}</code> : <span>••••••••</span>}<span className='ml-auto flex gap-2'>
            <Button size='sm' variant='outline' onClick={async () => { const r = await run(() => api('vault_reveal', { id: e.id, purpose: 'view' }, token)); if (r) { setVault((v) => ({ ...v, revealed: { ...v.revealed, [e.id]: r.password } })); setTimeout(() => setVault((v) => ({ ...v, revealed: { ...v.revealed, [e.id]: undefined } })), 30000); } }}>View</Button>
            <Button size='sm' variant='outline' onClick={async () => { const r = await run(() => api('vault_reveal', { id: e.id, purpose: 'copy' }, token)); if (r) { await navigator.clipboard.writeText(r.password); toast.success('Copied (audited).'); } }}>Copy</Button>
          </span></div>)}
          {vault.entries.length === 0 && <p className='text-sm text-muted-foreground'>No entries you can access yet.</p>}
        </div>}
      </div>}
    </div>
  );
}


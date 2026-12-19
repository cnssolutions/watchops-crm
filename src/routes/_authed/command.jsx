import { useState } from 'react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { commandForm, FilePicker, RecordFiles, RecordUpload, PeopleRoles } from '@/components/crm/command/CommandFiles';
import { personName } from '@/lib/command-people';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import PageHeader from '@/components/crm/PageHeader';
import VaultPanel from '@/components/crm/command/VaultPanel';
import PostingPipeline from '@/components/crm/command/PostingPipeline';
import MuseAccountsPanel from '@/components/crm/command/MuseAccountsPanel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useBrand } from '@/lib/brand-context';
import { useStaff } from '@/lib/use-staff';
import { useAuth } from '@/lib/AuthContext';
import { COMMAND_POLL_MS } from '@/lib/command-refresh';
import { useCommandUnread } from '@/lib/use-command-unread';
import { useAction } from '@/lib/use-action';
import { getCommandCenter, saveCommandTask, postCommandMessage, uploadCommandAttachment, getCommandAttachment } from '@/lib/fns-command';
import { PLAYBOOKS, TASK_CATEGORIES } from '@/lib/playbooks';

export const Route = createFileRoute('/_authed/command')({
  head: () => ({ meta: [{ title: 'Command Center · Marketing CRM' }] }),
  validateSearch: (search) => ({ tab: search.tab === 'chat' ? 'chat' : 'queue', assignee: typeof search.assignee === 'string' ? search.assignee.slice(0,64) : '' }),
  component: CommandCenter,
});

const TABS = [['queue', 'Task queue'], ['posting', 'Posting pipeline'], ['chat', 'Chat / notes'], ['approvals', 'Approvals'], ['playbooks', 'Playbooks & roles'], ['muse', 'Muse accounts'], ['vault', 'Vault']];
const STATUSES = [['queue', 'Queue'], ['in_progress', 'In progress'], ['review', 'Review'], ['approved', 'Approved'], ['blocked', 'Blocked'], ['done', 'Done']];
const catLabel = (c) => TASK_CATEGORIES.find(([k]) => k === c)?.[1] ?? c;

function CommandCenter() {
  const b = useBrand();
  const { staff } = useStaff();
  const { user } = useAuth();
  const search = Route.useSearch();
  const [tab, setTab] = useState(search.tab);
  const [checked, setChecked] = useState({});
  const [task, setTask] = useState({ title: '', description: '', category: 'posting', priority: 'normal', assignee_id: search.assignee, file_url: '', due_at: '' });
  const [msg, setMsg] = useState({ body: '', kind: 'chat' });
  const [chatFile, setChatFile] = useState(null);
  const [chatUploading, setChatUploading] = useState(false);
  const qc = useQueryClient();
  const uploadFn = useServerFn(uploadCommandAttachment);
  const linkFn = useServerFn(getCommandAttachment);
  async function upload(form) {
    const result = await uploadFn({ data: form });
    await qc.invalidateQueries({ queryKey: ['command'] });
    toast.success('File uploaded.');
    return result;
  }
  const openFile = (data) => linkFn({ data });
  const getFn = useServerFn(getCommandCenter);
  const { data, isLoading } = useQuery({ queryKey: ['command'], queryFn: () => getFn(), refetchInterval: COMMAND_POLL_MS, refetchIntervalInBackground: false, refetchOnWindowFocus: 'always' });
  const people = data?.people ?? staff;
  const unread = useCommandUnread(data?.messages, tab === 'chat', user?.id);
  const saveTask = useAction(saveCommandTask, { keys: ['command'], success: 'Task saved.', onDone: () => setTask({ ...task, title: '', description: '', file_url: '' }) });
  const postMsg = useAction(postCommandMessage, { keys: ['command'], success: 'Posted.', onDone: () => setMsg({ ...msg, body: '' }) });
  const tasks = data?.tasks ?? [];
  const moveTaskAction = useAction(saveCommandTask, { keys: ['command'], success: 'Task saved.' });
  const moveTask = (t, status) => moveTaskAction.mutate({ id: t.id, title: t.title, category: t.category, status, priority: t.priority });

  return (
    <div>
      <PageHeader title='Command Center' subtitle='One station for every Muse account: task queue, posting pipeline, chat/notes, approvals, files/status, playbooks and the role-based vault. Production cold outreach is PAUSED; nothing publishes without Connor approval.' />
      <div className='mb-4 flex flex-wrap gap-2'>{TABS.map(([k, label]) => <Button key={k} size='sm' variant={tab === k ? 'default' : 'outline'} onClick={() => setTab(k)}>{label}{k === 'chat' && unread > 0 && <Badge aria-label={unread + ' new messages'} variant='destructive' className='ml-1'>{unread} new</Badge>}{k === 'approvals' && data ? ' (' + (data.approvals.campaigns.length + data.approvals.posts.length + data.approvals.assets.length + tasks.filter((t) => t.status === 'review').length) + ')' : ''}</Button>)}</div>
      {isLoading && tab !== 'vault' && tab !== 'playbooks' && <p className='text-sm text-muted-foreground'>Loading…</p>}

      {tab === 'queue' && (
        <div className='space-y-4'>
          <div className='rounded-2xl border bg-white p-5 space-y-3'>
            <h3 className='font-semibold'>New task</h3>
            <div className='grid gap-2 md:grid-cols-4'>
              <Input placeholder='Task title' value={task.title} onChange={(e) => setTask({ ...task, title: e.target.value })} className='md:col-span-2' />
              <select className='h-10 rounded-md border bg-white px-2 text-sm' value={task.category} onChange={(e) => setTask({ ...task, category: e.target.value })}>{TASK_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <select className='h-10 rounded-md border bg-white px-2 text-sm' value={task.assignee_id} onChange={(e) => setTask({ ...task, assignee_id: e.target.value })}><option value=''>Assign to…</option>{people.map((s) => <option key={s.id} value={s.id}>{s.name} - {s.crm_role}</option>)}</select>
              <Input type='datetime-local' value={task.due_at} onChange={(e) => setTask({ ...task, due_at: e.target.value })} />
              <select className='h-10 rounded-md border bg-white px-2 text-sm' value={task.priority} onChange={(e) => setTask({ ...task, priority: e.target.value })}>{['low', 'normal', 'high', 'urgent'].map((p) => <option key={p}>{p}</option>)}</select>
              <Input placeholder='File link (Drive/Canva/asset URL, optional)' value={task.file_url} onChange={(e) => setTask({ ...task, file_url: e.target.value })} className='md:col-span-2' />
            </div>
            <Textarea placeholder='Brief / handoff notes. Include brand, hook, facts to check, and what done looks like.' value={task.description} onChange={(e) => setTask({ ...task, description: e.target.value })} />
            <Button disabled={!task.title.trim() || saveTask.isPending} onClick={() => saveTask.mutate({ title: task.title, description: task.description || undefined, category: task.category, priority: task.priority, assignee_id: task.assignee_id || undefined, assignee_label: personName(people, task.assignee_id, ''), file_url: task.file_url || undefined, due_at: task.due_at ? new Date(task.due_at).toISOString() : undefined })}>Add to queue</Button>
          </div>
          <div className='grid gap-4 xl:grid-cols-3'>
            {STATUSES.map(([status, label]) => (
              <div key={status} className='rounded-2xl border bg-white p-4 space-y-2'>
                <h3 className='font-semibold'>{label} ({tasks.filter((t) => t.status === status).length})</h3>
                {tasks.filter((t) => t.status === status).map((t) => (
                  <div key={t.id} className='rounded-xl bg-secondary/60 p-3 text-sm'>
                    <div className='font-medium'>{t.title}</div>
                    <div className='mt-1 flex flex-wrap gap-1'><Badge variant='outline'>{catLabel(t.category)}</Badge><Badge variant='outline'>{t.priority}</Badge>{t.assignee_id && <Badge variant='outline'>{personName(people, t.assignee_id, t.assignee_label || 'Former team member')}</Badge>}</div>
                    {t.description && <p className='mt-1 line-clamp-3 text-muted-foreground'>{t.description}</p>}
                    {t.file_url?.startsWith('https://') && <a className='underline' href={t.file_url} target='_blank' rel='noreferrer'>Open file</a>}
                    <RecordUpload record={t} kind='task' upload={upload} openFile={openFile} />
                    <div className='mt-2 flex flex-wrap gap-1'>{STATUSES.filter(([s]) => s !== status).map(([s, l]) => <Button key={s} size='sm' variant='outline' onClick={() => moveTask(t, s)}>{l}</Button>)}</div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'posting' && <PostingPipeline queue={data?.posting_queue ?? []} assets={data?.asset_library ?? []} brands={b.brands} staff={people} upload={upload} openFile={openFile} />}

      {tab === 'chat' && (
        <div className='space-y-4'>
          <div className='rounded-2xl border bg-white p-5 space-y-3'>
            <div className='flex gap-2'><Button size='sm' variant={msg.kind === 'chat' ? 'default' : 'outline'} onClick={() => setMsg({ ...msg, kind: 'chat' })}>Chat</Button><Button size='sm' variant={msg.kind === 'note' ? 'default' : 'outline'} onClick={() => setMsg({ ...msg, kind: 'note' })}>Note</Button></div>
            <Textarea placeholder='Message for the team / next Muse account. No passwords here - use the Vault.' value={msg.body} onChange={(e) => setMsg({ ...msg, body: e.target.value })} />
            <FilePicker file={chatFile} setFile={setChatFile} disabled={chatUploading} />
            <Button disabled={(!msg.body.trim() && !chatFile) || postMsg.isPending || chatUploading} onClick={async () => {
              if (!chatFile) { postMsg.mutate(msg); return; }
              setChatUploading(true);
              try { await upload(commandForm({ kind: 'message', body: msg.body, message_kind: msg.kind }, chatFile)); setChatFile(null); setMsg((current) => current.body === msg.body ? { ...current, body: '' } : current); }
              catch (e) { toast.error(e.message || 'Upload failed.'); }
              finally { setChatUploading(false); }
            }}>{chatUploading ? 'Uploading…' : 'Post'}</Button>
          </div>
          <div className='space-y-2'>{(data?.messages ?? []).slice().reverse().map((m) => <div key={m.id} className='rounded-2xl border bg-white p-4 text-sm'><div className='flex flex-wrap gap-2'><span className='font-medium'>{m.author_label}</span><Badge variant='outline'>{m.kind}</Badge><span className='text-muted-foreground'>{m.created_date ? new Date(m.created_date).toLocaleString() : ''}</span></div><p className='mt-1 whitespace-pre-wrap'>{m.body}</p>{m.file_url?.startsWith('https://') && <a className='underline' href={m.file_url} target='_blank' rel='noreferrer'>{m.file_name || 'Open file'}</a>}<RecordFiles record={m} kind='message' openFile={openFile} /></div>)}</div>
        </div>
      )}

      {tab === 'approvals' && data && (
        <div className='grid gap-4 lg:grid-cols-2'>
          <div className='rounded-2xl border bg-white p-5 space-y-2'><h3 className='font-semibold'>Tasks in review</h3>{tasks.filter((t) => t.status === 'review').map((t) => <div key={t.id} className='rounded-xl bg-secondary/60 p-3 text-sm'><span className='font-medium'>{t.title}</span> <Badge variant='outline'>{catLabel(t.category)}</Badge><div className='mt-2 flex gap-2'><Button size='sm' onClick={() => moveTask(t, 'approved')}>Approve</Button><Button size='sm' variant='outline' onClick={() => moveTask(t, 'in_progress')}>Send back</Button></div></div>)}{tasks.every((t) => t.status !== 'review') && <p className='text-sm text-muted-foreground'>Nothing in review.</p>}</div>
          <div className='rounded-2xl border bg-white p-5 space-y-2'><h3 className='font-semibold'>Posts awaiting approval</h3>{data.approvals.posts.map((p) => <div key={p.id} className='rounded-xl bg-secondary/60 p-3 text-sm'><span className='font-medium'>{p.title}</span> <Badge variant='outline'>{p.platform}</Badge><div className='text-muted-foreground'>Approve in Posting pipeline tab (different person than author).</div></div>)}{data.approvals.posts.length === 0 && <p className='text-sm text-muted-foreground'>No posts in review.</p>}</div>
          <div className='rounded-2xl border bg-white p-5 space-y-2'><h3 className='font-semibold'>Assets in review</h3>{data.approvals.assets.map((a) => <div key={a.id} className='rounded-xl bg-secondary/60 p-3 text-sm'><Link className='font-medium underline' to='/studio-asset/$id' params={{ id: a.id }}>{a.name || a.brief || 'Asset'}</Link></div>)}{data.approvals.assets.length === 0 && <p className='text-sm text-muted-foreground'>No assets in review.</p>}</div>
          <div className='rounded-2xl border bg-white p-5 space-y-2'><h3 className='font-semibold'>Campaigns pending approval (cold outreach paused)</h3>{data.approvals.campaigns.map((c) => <div key={c.id} className='rounded-xl bg-secondary/60 p-3 text-sm'><Link className='font-medium underline' to='/campaign/$id' params={{ id: c.id }}>{c.name}</Link><div className='text-muted-foreground'>Approval does not unpause sending. Connor approval required before any send.</div></div>)}{data.approvals.campaigns.length === 0 && <p className='text-sm text-muted-foreground'>No campaigns pending.</p>}</div>
        </div>
      )}

      {tab === 'playbooks' && (
        <div className='space-y-4'>
          <PeopleRoles people={people} />
          {PLAYBOOKS.map((p) => (
            <div key={p.id} className='rounded-2xl border bg-white p-5'><div className='flex flex-wrap gap-2'><h3 className='font-semibold'>{p.title}</h3><Badge variant='outline'>{p.lane}</Badge></div>
              <ol className='mt-3 space-y-2 text-sm'>{p.steps.map((s, i) => { const key = p.id + i; return <li key={key} className='flex gap-2'><input type='checkbox' checked={!!checked[key]} onChange={(e) => setChecked({ ...checked, [key]: e.target.checked })} className='mt-1' /><span className={checked[key] ? 'line-through text-muted-foreground' : ''}>{s}</span></li>; })}</ol>
            </div>
          ))}
        </div>
      )}

      {tab === 'muse' && <MuseAccountsPanel />}
      {tab === 'vault' && <VaultPanel />}
    </div>
  );
}


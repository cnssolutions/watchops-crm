import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { savePost, transitionPost } from '@/lib/fns-content';
import { useAction } from '@/lib/use-action';

const PLATFORMS = ['Instagram', 'Facebook', 'TikTok', 'YouTube Shorts', 'YouTube', 'LinkedIn', 'Other'];
const LABEL = { draft: 'Draft', in_review: 'In review - needs approval', approved: 'Approved - awaiting Connor go', scheduled: 'Scheduled queue - NOT published' };
const fmt = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'No date yet');

// Queue only: this screen can draft, review, approve and queue posts. It has
// no publish button on purpose - publishing/scheduling on Facebook or
// Instagram happens only after Connor approves (see Playbooks).
export default function PostingPipeline({ queue = [], assets = [], brands = [], staff = [] }) {
  const [f, setF] = useState({ brand_id: '', title: '', platform: 'Instagram', caption: '', scheduled_at: '', asset_id: '', owner_id: '' });
  const save = useAction(savePost, { keys: ['command'], success: 'Post queued as draft. Move it to review when ready.', onDone: () => setF({ ...f, title: '', caption: '', scheduled_at: '', asset_id: '' }) });
  const move = useAction(transitionPost, { keys: ['command'], success: 'Post updated.' });
  const brandName = (id) => brands.find((b) => b.id === id)?.name ?? '';
  const ownerName = (id) => staff.find((s) => s.id === id)?.name ?? '';
  const upcoming = queue.filter((p) => p.scheduled_at).sort((a, b) => String(a.scheduled_at).localeCompare(String(b.scheduled_at)));
  const unscheduled = queue.filter((p) => !p.scheduled_at);
  const row = (p) => (
    <div key={p.id} className='rounded-xl bg-secondary/60 p-3 text-sm'>
      <div className='flex flex-wrap items-center gap-2'><span className='font-medium'>{p.title}</span><Badge variant='outline'>{p.platform}</Badge><Badge>{LABEL[p.status] ?? p.status}</Badge><span className='text-muted-foreground'>{brandName(p.brand_id)} · {fmt(p.scheduled_at)}{p.owner_id ? ' · ' + ownerName(p.owner_id) : ''}</span></div>
      {p.caption && <p className='mt-1 line-clamp-2 text-muted-foreground'>{p.caption}</p>}
      <div className='mt-2 flex flex-wrap gap-2'>
        {p.status === 'draft' && <Button size='sm' onClick={() => move.mutate({ id: p.id, to: 'in_review' })}>Send to review</Button>}
        {p.status === 'in_review' && <><Button size='sm' onClick={() => move.mutate({ id: p.id, to: 'approved' })}>Approve (different person)</Button><Button size='sm' variant='outline' onClick={() => move.mutate({ id: p.id, to: 'draft' })}>Back to draft</Button></>}
        {p.status === 'approved' && <Button size='sm' variant='outline' onClick={() => move.mutate({ id: p.id, to: 'scheduled' })}>Add to scheduled queue</Button>}
        {p.status === 'scheduled' && <span className='text-xs text-muted-foreground'>Queued only. Schedule/publish on the platform only after Connor says go, then record the live link in the Publishing Calendar.</span>}
      </div>
    </div>
  );
  return (
    <div className='space-y-4'>
      <div className='rounded-2xl bg-amber-100 p-4 text-sm text-amber-900'><strong>Posting pipeline is queue-only.</strong> Draft, review and approve here starting today. Nothing is published or scheduled on Facebook/Instagram without Connor approval. Cold outreach remains paused.</div>
      <div className='rounded-2xl border bg-white p-5 space-y-3'>
        <h3 className='font-semibold'>Queue a scheduled post</h3>
        <div className='grid gap-2 md:grid-cols-3'>
          <select className='h-10 rounded-md border bg-white px-2 text-sm' value={f.brand_id} onChange={(e) => setF({ ...f, brand_id: e.target.value })}><option value=''>Brand…</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          <select className='h-10 rounded-md border bg-white px-2 text-sm' value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select>
          <Input type='datetime-local' value={f.scheduled_at} onChange={(e) => setF({ ...f, scheduled_at: e.target.value })} />
          <Input placeholder='Post title / hook' value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className='md:col-span-2' />
          <select className='h-10 rounded-md border bg-white px-2 text-sm' value={f.owner_id} onChange={(e) => setF({ ...f, owner_id: e.target.value })}><option value=''>Owner (Muse account)…</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name} - {s.crm_role}</option>)}</select>
          <select className='h-10 rounded-md border bg-white px-2 text-sm md:col-span-3' value={f.asset_id} onChange={(e) => setF({ ...f, asset_id: e.target.value })}><option value=''>Link asset from library (optional)…</option>{assets.filter((a) => !f.brand_id || a.brand_id === f.brand_id).map((a) => <option key={a.id} value={a.id}>{a.name || a.brief || a.id} ({a.status})</option>)}</select>
        </div>
        <Textarea placeholder='Caption draft (per platform). Check facts; no invented prices or claims.' value={f.caption} onChange={(e) => setF({ ...f, caption: e.target.value })} />
        <Button disabled={!f.brand_id || !f.title.trim() || save.isPending} onClick={() => save.mutate({ brand_id: f.brand_id, title: f.title, platform: f.platform, caption: f.caption || undefined, scheduled_at: f.scheduled_at ? new Date(f.scheduled_at).toISOString() : undefined, asset_id: f.asset_id || undefined, owner_id: f.owner_id || undefined })}>Add to queue (draft)</Button>
      </div>
      <div className='grid gap-4 lg:grid-cols-2'>
        <div className='rounded-2xl border bg-white p-5 space-y-2'><h3 className='font-semibold'>Content calendar / scheduler queue ({upcoming.length})</h3>{upcoming.map(row)}{upcoming.length === 0 && <p className='text-sm text-muted-foreground'>No dated posts queued yet. Add the first one above.</p>}</div>
        <div className='rounded-2xl border bg-white p-5 space-y-2'><h3 className='font-semibold'>Unscheduled queue ({unscheduled.length})</h3>{unscheduled.map(row)}{unscheduled.length === 0 && <p className='text-sm text-muted-foreground'>Nothing waiting for a date.</p>}</div>
      </div>
      <div className='rounded-2xl border bg-white p-5'>
        <div className='flex items-center justify-between'><h3 className='font-semibold'>Asset library ({assets.length})</h3><Link to='/studio' className='text-sm underline'>Open Content Studio</Link></div>
        <div className='mt-2 grid gap-2 md:grid-cols-2'>{assets.slice(0, 30).map((a) => <div key={a.id} className='rounded-xl bg-secondary/60 p-3 text-sm'><span className='font-medium'>{a.name || a.brief || 'Untitled asset'}</span> <Badge variant='outline'>{a.type || 'asset'}</Badge> <Badge>{a.status}</Badge><div className='text-muted-foreground'>{brandName(a.brand_id)}{a.due_at ? ' · due ' + fmt(a.due_at) : ''}</div></div>)}{assets.length === 0 && <p className='text-sm text-muted-foreground'>No assets yet. Create briefs in Content Studio, edit in Canva/photo/video tools, upload finals there.</p>}</div>
      </div>
    </div>
  );
}

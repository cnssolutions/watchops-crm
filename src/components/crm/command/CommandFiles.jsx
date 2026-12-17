import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { COMMAND_FILE_ACCEPT, MAX_COMMAND_FILE, recordFiles } from '@/lib/command-file-validation';
import { roleDescription } from '@/lib/command-people';

export function commandForm(fields, file) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => { if (v !== undefined && v !== null) form.append(k, v); });
  form.append('file', file);
  return form;
}
export function FilePicker({ file, setFile, disabled, label = 'Attach file' }) {
  return <div className='flex flex-wrap items-center gap-2 text-sm'>
    <label className='inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm font-medium'>
      {label}
      <input type='file' className='sr-only' aria-label={label} disabled={disabled} accept={COMMAND_FILE_ACCEPT} onChange={(e) => {
        const selected = e.target.files?.[0]; e.target.value = '';
        if (!selected) return;
        if (selected.size > MAX_COMMAND_FILE) { toast.error('File exceeds 25 MB.'); return; }
        setFile(selected);
      }} />
    </label>
    {file && <><span className='break-all'>{file.name}</span><Button size='sm' variant='ghost' disabled={disabled} onClick={() => setFile(null)}>Remove</Button></>}
  </div>;
}
function FileLink({ file, kind, id, openFile }) {
  const [link, setLink] = useState(null);
  const [busy, setBusy] = useState(false);
  return <div className='flex flex-wrap items-center gap-2 text-sm'>
    <span className='break-all'>{file.name || 'Attachment'}</span>
    <Button size='sm' variant='outline' disabled={busy} onClick={async () => {
      setBusy(true);
      try { const r = await openFile({ kind, id, file_uri: file.file_uri }); setLink(r.signed_url); }
      catch (e) { toast.error(e.message || 'Could not open file.'); }
      finally { setBusy(false); }
    }}>{busy ? 'Getting link…' : 'Get view link'}</Button>
    {link && <a className='underline' href={link} target='_blank' rel='noreferrer'>View / download</a>}
    {link && /\.(png|jpe?g|webp|gif)$/i.test(file.name ?? '') && <img src={link} alt={file.name} className='max-h-24 max-w-full rounded object-contain' />}
  </div>;
}
export function RecordFiles({ record, kind, openFile }) {
  return <div className='space-y-1'>{recordFiles(kind, record).map((file, i) => <FileLink key={file.file_uri + ':' + i} file={file} kind={kind} id={record.id} openFile={openFile} />)}</div>;
}
export function RecordUpload({ record, kind, upload, openFile }) {
  const [file, setFile] = useState(null);
  const [role, setRole] = useState('raw');
  const [busy, setBusy] = useState(false);
  return <div className='space-y-2'>
    <RecordFiles record={record} kind={kind} openFile={openFile} />
    {record.status !== 'archived' && <>
      {kind === 'asset' && <select aria-label='File role' value={role} onChange={(e) => setRole(e.target.value)} className='rounded border bg-white p-1 text-sm'><option value='raw'>Original</option><option value='revision'>Revision</option><option value='final'>Final export</option></select>}
      <FilePicker file={file} setFile={setFile} disabled={busy} label={kind === 'asset' ? 'Choose asset file' : 'Attach to task'} />
      {file && <Button size='sm' disabled={busy} onClick={async () => {
        setBusy(true);
        try { await upload(commandForm({ kind, id: record.id, role }, file)); setFile(null); }
        catch (e) { toast.error(e.message || 'Upload failed.'); }
        finally { setBusy(false); }
      }}>{busy ? 'Uploading…' : 'Upload attachment'}</Button>}
    </>}
  </div>;
}
export function CommandAssetLibrary({ assets, brands, upload, openFile }) {
  const [brand, setBrand] = useState('');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  return <section className='space-y-3 rounded-2xl border bg-white p-5'>
    <h3 className='font-semibold'>Asset library ({assets.length})</h3>
    <div className='space-y-2 rounded-xl border p-3'>
      <h4 className='font-medium'>Upload new asset</h4>
      <select value={brand} onChange={(e) => setBrand(e.target.value)} className='rounded border bg-white p-2 text-sm'><option value=''>Choose brand…</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <Input placeholder='Asset title' value={title} onChange={(e) => setTitle(e.target.value)} />
      <FilePicker file={file} setFile={setFile} disabled={busy} label='Choose file (25 MB max)' />
      <Button disabled={busy || !brand || !title.trim() || !file} onClick={async () => {
        setBusy(true);
        try { await upload(commandForm({ kind: 'new_asset', brand_id: brand, title }, file)); setFile(null); setTitle(''); }
        catch (e) { toast.error(e.message || 'Upload failed.'); }
        finally { setBusy(false); }
      }}>{busy ? 'Uploading…' : 'Create asset'}</Button>
    </div>
    <div className='grid gap-3 md:grid-cols-2'>{assets.map((a) => <div className='space-y-2 rounded-xl bg-secondary/60 p-3' key={a.id}><span className='font-medium'>{a.name || a.brief || 'Untitled asset'}</span> <Badge>{a.status}</Badge><RecordUpload record={a} kind='asset' upload={upload} openFile={openFile} /></div>)}</div>
  </section>;
}
export function PeopleRoles({ people }) {
  return <section className='rounded-2xl border bg-white p-5 space-y-2'><h3 className='font-semibold'>Role assignments</h3>{people.map((p) => <div key={p.id} className='flex flex-wrap items-center gap-2 border-b py-2 text-sm'><span className='font-medium'>{p.name}</span><Badge variant='outline'>{p.crm_role}</Badge><span className='text-muted-foreground'>{roleDescription(p)}</span></div>)}{!people.length && <p className='text-sm text-muted-foreground'>No active team members found.</p>}</section>;
}

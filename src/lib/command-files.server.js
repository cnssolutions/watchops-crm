import { z } from 'zod';
import { svc, assertCan, assertBrand, crmRole, saveRecord, httpError } from '@/lib/crm-core.server';
import { validateCommandFile, isPrivateFile, recordFiles, MAX_PRIVATE_FILE_URI } from './command-file-validation';
import { storeCommandFile, signCommandFile, attachmentPersistenceError } from './command-file-storage.server';
const target = z.object({ kind: z.enum(['task', 'message', 'asset', 'new_asset']), id: z.string().max(64).optional(), body: z.string().max(4000).optional(), message_kind: z.enum(['chat','note']).optional(), brand_id: z.string().max(64).optional(), title: z.string().trim().max(160).optional(), role: z.enum(['raw','revision','final']).default('raw') });
export const fileLinkSchema = z.object({ kind: z.enum(['task','message','asset']), id: z.string().min(1).max(64), file_uri: z.string().max(MAX_PRIVATE_FILE_URI).refine(isPrivateFile) });
const entities = { task: 'CommandTask', message: 'CommandMessage', asset: 'ContentAsset' };
function authorise(user, kind, write) {
  if (!user) return; // Muse session validated by the HTTP route before calling this module.
  if (!crmRole(user)) throw httpError(403, 'FORBIDDEN', 'No CRM role assigned.');
  if (kind === 'asset' || kind === 'new_asset') assertCan(user, 'content');
  if (write && kind === 'task') assertCan(user, 'tasks');
}
export async function uploadCommandFile(ctx, actor, form, user) {
  const raw = Object.fromEntries([...form.entries()].filter(([key]) => key !== 'file'));
  const d = target.parse(raw);
  authorise(user, d.kind, true);
  const s = svc(ctx);
  let rec;
  if (d.kind === 'task' || d.kind === 'asset') {
    if (!d.id) throw httpError(400, 'TARGET', 'Choose a saved record.');
    rec = await s.entities[entities[d.kind]].get(d.id);
    if (!rec) throw httpError(404, 'TARGET', 'Record not found.');
    if (d.kind === 'asset') {
      if (user) assertBrand(user, rec.brand_id);
      if (rec.status === 'archived') throw httpError(409, 'LOCKED', 'Archived assets cannot change.');
    }
    if (recordFiles(d.kind, rec).length >= 50) throw httpError(422, 'LIMIT', 'This record already has 50 files.');
  }
  if (d.kind === 'new_asset') {
    if (!d.brand_id || !d.title || !(await s.entities.Brand.get(d.brand_id))) throw httpError(422, 'BRAND', 'Choose a brand and enter an asset title.');
    if (user) assertBrand(user, d.brand_id);
  }
  const file = form.get('file');
  let info;
  try { info = await validateCommandFile(file); } catch (e) { throw httpError(422, 'FILE', e.message); }
  const verifiedFile = new File([file], info.name, { type: info.mime });
  const file_uri = await storeCommandFile(s.integrations.Core, verifiedFile);
  const persist = async (...args) => {
    try { return await saveRecord(ctx, actor, ...args); }
    catch (error) { throw attachmentPersistenceError(error); }
  };
  const entry = { file_uri, name: info.name, uploaded_by: actor.id, uploaded_at: new Date().toISOString() };
  if (d.kind === 'task') return persist('CommandTask', rec.id, { attachments: [...(rec.attachments ?? []), entry] }, 'attach_file');
  if (d.kind === 'message') return persist('CommandMessage', null, { body: d.body?.trim() || info.name, kind: d.message_kind ?? 'chat', channel: 'general', author_id: actor.id, author_label: actor.label, file_uri, file_name: info.name }, 'post_message_with_file');
  if (d.kind === 'new_asset') return persist('ContentAsset', null, { brand_id: d.brand_id, name: d.title, type: info.type, owner_id: actor.id, author_id: actor.id, status: 'draft', version: 1, raw_files: [entry], revisions: [], finals: [] }, 'upload_asset');
  const key = { raw: 'raw_files', revision: 'revisions', final: 'finals' }[d.role];
  const previous = rec[key] ?? [];
  const patch = { [key]: [...previous, { ...entry, ...(d.role === 'raw' ? {} : { version: previous.length + 1 }) }] };
  if (['approved','in_review'].includes(rec.status) && d.role !== 'raw') Object.assign(patch, { status: d.role === 'revision' ? 'editing' : 'in_review', approved_by: '', approved_at: '', approved_final_uri: '' });
  return persist('ContentAsset', rec.id, patch, 'attach_asset_file');
}
export async function commandFileLink(ctx, raw, user) {
  const d = fileLinkSchema.parse(raw);
  authorise(user, d.kind, false);
  const rec = await svc(ctx).entities[entities[d.kind]].get(d.id);
  if (!rec) throw httpError(404, 'NOT_FOUND', 'No such record.');
  if (user && d.kind === 'asset') assertBrand(user, rec.brand_id);
  if (!recordFiles(d.kind, rec).some((f) => f.file_uri === d.file_uri)) throw httpError(404, 'NOT_FOUND', 'File is not attached to this record.');
  const signed_url = await signCommandFile(svc(ctx).integrations.Core, d.file_uri);
  return { signed_url };
}

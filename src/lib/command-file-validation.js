export const MAX_COMMAND_FILE = 25 * 1024 * 1024;
export const COMMAND_FILE_ACCEPT = '.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.pdf';
const ascii = (bytes, offset, value) => [...value].every((ch, i) => bytes[offset + i] === ch.charCodeAt(0));
const matches = (bytes, prefix) => prefix.every((v, i) => bytes[i] === v);
export async function validateCommandFile(file) {
  if (!(file instanceof File) || file.size < 1 || file.size > MAX_COMMAND_FILE) throw new Error('Choose a file no larger than 25 MB.');
  const name = file.name.trim();
  if (!name || name.length > 200 || name.includes('/') || name.includes('\\') || [...name].some((c) => c.charCodeAt(0) < 32)) throw new Error('Invalid file name.');
  const ext = name.split('.').pop().toLowerCase();
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const valid = ext === 'png' ? matches(bytes, [137,80,78,71,13,10,26,10])
    : ['jpg', 'jpeg'].includes(ext) ? matches(bytes, [255,216,255])
    : ext === 'webp' ? ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')
    : ext === 'gif' ? ascii(bytes, 0, 'GIF87a') || ascii(bytes, 0, 'GIF89a')
    : ['mp4', 'mov'].includes(ext) ? ascii(bytes, 4, 'ftyp')
    : ext === 'pdf' ? ascii(bytes, 0, '%PDF-') : false;
  if (!valid) throw new Error('Unsupported file or file contents do not match its extension.');
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', pdf: 'application/pdf' }[ext];
  return { name, mime, type: ['mp4','mov'].includes(ext) ? 'video' : ext === 'pdf' ? 'doc' : 'image' };
}
export const isPrivateFile = (uri) => typeof uri === 'string' && uri.startsWith('private/') && uri.length <= 500;
export function recordFiles(kind, record) {
  if (kind === 'task') return record.attachments ?? [];
  if (kind === 'message') return record.file_uri ? [{ file_uri: record.file_uri, name: record.file_name }] : [];
  return [...(record.raw_files ?? []), ...(record.revisions ?? []), ...(record.finals ?? [])];
}

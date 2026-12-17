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
// Storage references are opaque identifiers returned by UploadPrivateFile,
// not browser-accessible URLs. Privacy is checked by Base44's private signer
// at upload time; a download also requires exact record membership.
export const MAX_PRIVATE_FILE_URI = 2048;
export function isPrivateFile(uri) {
  if (typeof uri !== 'string' || !uri || uri.length > MAX_PRIVATE_FILE_URI || uri !== uri.trim()) return false;
  if ([...uri].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) || /[\\?#]/.test(uri) || uri.startsWith('/')) return false;
  // Recognize storage URI schemes while rejecting web URLs, data URLs,
  // local paths and arbitrary protocol handlers. Relative storage keys are
  // also valid; do not impose the SDK documentation example's private/ prefix.
  const scheme = uri.match(/^([a-z][a-z0-9+.-]*):/i);
  if (scheme && !/^(?:(?:gs|gcs|s3|r2):\/\/[^/]+\/.+|(?:private|base44):\/\/[^/].*)$/i.test(uri)) return false;
  const key = scheme ? uri.slice(uri.indexOf('://') + 3) : uri;
  if (/^[A-Za-z]:/.test(key) || key.split('/').some(part => !part || part === '.' || part === '..')) return false;
  // Reject encoded traversal/control/slash tricks without rewriting the key.
  return !/%(?:0[0-9a-f]|1[0-9a-f]|7f|2e|2f|5c|25)/i.test(key);
}
export function recordFiles(kind, record) {
  if (kind === 'task') return record.attachments ?? [];
  if (kind === 'message') return record.file_uri ? [{ file_uri: record.file_uri, name: record.file_name }] : [];
  return [...(record.raw_files ?? []), ...(record.revisions ?? []), ...(record.finals ?? [])];
}

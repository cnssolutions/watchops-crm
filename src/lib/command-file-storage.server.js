import { httpError } from './crm-core.server';
import { isPrivateFile } from './command-file-validation';

// The SDK normally unwraps the HTTP response. Accept the documented field
// directly and the same field in transport/result wrappers. Never use file_url
// (public upload) as a fallback or print a returned URI or signed URL.
function readField(response, field) {
  return response?.[field] ?? response?.data?.[field] ?? response?.result?.[field] ?? response?.data?.result?.[field];
}
function describeField(response, field) {
  const value = readField(response, field);
  if (value === undefined || value === null) return field + ' missing';
  if (typeof value !== 'string') return field + ' is not a string';
  if (!value.trim()) return field + ' is empty';
  if (/^https?:/i.test(value)) return field + ' is a web URL';
  return field + ' is not a valid storage reference';
}
const statusMessages = {
  400: 'invalid storage request',
  401: 'storage authentication failed',
  403: 'storage permission denied',
  404: 'storage file or integration not found',
  413: 'file exceeds the storage limit',
  415: 'storage rejected the media type',
  422: 'storage rejected the request data',
  429: 'storage rate limit reached',
  500: 'storage service internal error',
  502: 'storage gateway error',
  503: 'storage service unavailable',
  504: 'storage request timed out',
};
function safeFailureDetail(error) {
  const status = Number(error?.status ?? error?.response?.status);
  if (Number.isInteger(status) && status >= 400 && status <= 599) return 'HTTP ' + status + (statusMessages[status] ? ' (' + statusMessages[status] + ')' : '');
  // Classify common transport failures without exposing provider response
  // bodies, URLs, headers, credentials, filenames or submitted file contents.
  const message = typeof error?.message === 'string' ? error.message : '';
  if (/timeout|timed out/i.test(message)) return 'request timed out';
  if (/network|fetch failed|connection/i.test(message)) return 'network connection failed';
  if (/too large|size limit|payload too large/i.test(message)) return 'file exceeds the storage limit';
  if (/unsupported (file|media)|invalid (file|mime)/i.test(message)) return 'storage rejected the file type';
  if (/permission|forbidden|unauthorized/i.test(message)) return 'storage permission denied';
  return 'provider returned an unexpected error without a usable status';
}
function failure(stage, detail) {
  const message = stage + ': ' + detail + '.';
  console.error('[Command private files] ' + message);
  return httpError(502, 'COMMAND_FILE_STORAGE', message);
}
function isSignedUrl(value) {
  if (typeof value !== 'string' || [...value].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}
export async function signCommandFile(core, fileUri, stage = 'Private file link failed') {
  let response;
  try { response = await core.CreateFileSignedUrl({ file_uri: fileUri, expires_in: 300 }); }
  catch (error) { throw failure(stage, safeFailureDetail(error)); }
  const signedUrl = readField(response, 'signed_url');
  if (!isSignedUrl(signedUrl)) throw failure(stage, 'storage did not return a valid HTTPS signed_url');
  return signedUrl;
}
export async function storeCommandFile(core, file) {
  let response;
  try { response = await core.UploadPrivateFile({ file }); }
  catch (error) { throw failure('Private file upload failed', safeFailureDetail(error)); }
  const fileUri = readField(response, 'file_uri');
  if (!isPrivateFile(fileUri)) throw failure('Private file upload failed', describeField(response, 'file_uri'));
  // A path prefix does not prove a reference is private. Ask the provider to
  // sign the exact reference before attaching it. Discard the temporary URL.
  // Never persist it or fall back to a public upload.
  await signCommandFile(core, fileUri, 'File uploaded but private storage verification failed');
  return fileUri;
}
export function attachmentPersistenceError(error) {
  return failure('File uploaded but attachment save could not be confirmed; reload before retrying', safeFailureDetail(error));
}

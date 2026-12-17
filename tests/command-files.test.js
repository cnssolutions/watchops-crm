import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isPrivateFile, recordFiles } from '../src/lib/command-file-validation.js';

// Resolve the app's Vite aliases in Node and exercise the real server handlers
// with the SDK integration boundary and database replaced by in-memory mocks.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/') || specifier.startsWith('./')) {
      const url = specifier.startsWith('@/') ? new URL('../src/' + specifier.slice(2), import.meta.url) : new URL(specifier, context.parentURL);
      if (!existsSync(fileURLToPath(url)) && existsSync(fileURLToPath(url) + '.js')) return next(url.href + '.js', context);
    }
    return next(specifier, context);
  },
});
const { uploadCommandFile, commandFileLink } = await import('../src/lib/command-files.server.js');
hooks.deregister();
const editor = { id: 'editor', crm_role: 'Marketing', role: 'user', brand_ids: ['brand'] };
const actor = { id: 'muse:editor', type: 'agent', label: 'Editor' };
const png = () => new File([Uint8Array.from([137,80,78,71,13,10,26,10])], 'editor-sample-edit.png');
const mp4 = () => new File([Uint8Array.from([0,0,0,24,102,116,121,112,105,115,111,109])], 'editor-sample-edit.mp4');
const pdf = () => new File(['%PDF-1.7'], 'sample.pdf');
const form = (file, fields) => { const data = new FormData(); for (const [k,v] of Object.entries(fields)) data.set(k,v); data.set('file', file); return data; };
const signedUrl = 'https://storage.example.invalid/signed-test';
function fixture(responses, options = {}) {
  const rows = {
    CommandTask: [{ id: 'task', title: 'Audit Editor tools', attachments: [] }, { id: 'other', attachments: [] }],
    CommandMessage: [], ContentAsset: [], Brand: [{ id: 'brand' }], AuditLog: [],
  };
  const entities = Object.fromEntries(Object.entries(rows).map(([name, records]) => [name, {
    get: async id => structuredClone(records.find(r => r.id === id)),
    create: async data => { const row = { id: name + records.length, ...structuredClone(data) }; records.push(row); return structuredClone(row); },
    update: async (id, data) => {
      if (options.failSave) throw Object.assign(new Error('database failed'), { status: 503 });
      const row = records.find(r => r.id === id); Object.assign(row, structuredClone(data)); return structuredClone(row);
    },
  }]));
  const uploads = [], signs = [];
  const core = {
    UploadPrivateFile: async ({ file }) => { uploads.push({ name: file.name, type: file.type }); if (options.uploadError) throw options.uploadError; return responses.shift(); },
    CreateFileSignedUrl: async input => { signs.push(input); if (options.signError) throw options.signError; return options.signResponse ?? { signed_url: signedUrl }; },
    UploadFile: async () => assert.fail('Must never use public storage'),
  };
  const ctx = { getBase44: () => ({ asServiceRole: { entities, integrations: { Core: core } } }) };
  return { ctx, rows, entities, uploads, signs };
}

test('PNG and MP4 persist on task and use the exact returned storage URI to open after re-read', async () => {
  const refs = ['private/user123/editor-sample-edit.png', 'gs://private-bucket/app/editor-sample-edit.mp4'];
  const f = fixture(refs.map(file_uri => ({ file_uri })));
  await uploadCommandFile(f.ctx, actor, form(png(), { kind: 'task', id: 'task' }), editor);
  await uploadCommandFile(f.ctx, actor, form(mp4(), { kind: 'task', id: 'task' }), editor);
  const reloaded = await f.entities.CommandTask.get('task');
  assert.deepEqual(recordFiles('task', reloaded).map(e => e.file_uri), refs);
  assert.deepEqual(f.uploads.map(e => e.type), ['image/png', 'video/mp4']);
  assert.equal(f.rows.AuditLog.length, 2);
  for (const file of reloaded.attachments) {
    assert.equal(file.uploaded_by, actor.id);
    assert.equal((await commandFileLink(f.ctx, { kind: 'task', id: 'task', file_uri: file.file_uri }, editor)).signed_url, signedUrl);
  }
  assert.deepEqual(f.signs, [...refs, ...refs].map(file_uri => ({ file_uri, expires_in: 300 })));
  assert.ok(!JSON.stringify(reloaded).includes(signedUrl));
  assert.ok(!JSON.stringify(f.rows.AuditLog).includes(signedUrl));
  await assert.rejects(commandFileLink(f.ctx, { kind: 'task', id: 'other', file_uri: refs[0] }, editor), { status: 404 });
  assert.equal(f.signs.length, 4);
});

test('chat upload uses direct and wrapped storage responses, persists filenames and opens via signer', async () => {
  const refs = ['gs://private-bucket/app/editor-sample-edit.png', 'app/private/editor-sample-edit.mp4', 'private://app/sample.pdf'];
  const f = fixture([{ file_uri: refs[0] }, { data: { file_uri: refs[1] } }, { result: { file_uri: refs[2] } }], { signResponse: { data: { signed_url: signedUrl } } });
  for (const file of [png(), mp4(), pdf()]) {
    // Muse route passes the authorized account as an actor (no Base44 user).
    const row = await uploadCommandFile(f.ctx, actor, form(file, { kind: 'message', body: 'Sample export' }));
    const reloaded = await f.entities.CommandMessage.get(row.id);
    assert.equal(reloaded.body, 'Sample export');
    assert.equal(reloaded.file_name, file.name);
    assert.equal(reloaded.author_id, actor.id);
    assert.equal((await commandFileLink(f.ctx, { kind: 'message', id: row.id, file_uri: reloaded.file_uri })).signed_url, signedUrl);
  }
  assert.deepEqual(f.rows.CommandMessage.map(e => e.file_uri), refs);
  assert.deepEqual(f.rows.AuditLog.map(e => e.action), ['post_message_with_file', 'post_message_with_file', 'post_message_with_file']);
});

test('public URL, missing field and malformed storage references fail closed without saving', async () => {
  for (const response of [{ file_url: 'https://storage.example.invalid/public' }, { file_uri: 'https://storage.example.invalid/public' }, { file_uri: null }, { file_uri: '../outside' }, { file_uri: 'javascript:alert(1)' }]) {
    const f = fixture([response]);
    await assert.rejects(uploadCommandFile(f.ctx, actor, form(png(), { kind: 'task', id: 'task' }), editor), /Private file upload failed: file_uri/);
    assert.equal(f.rows.CommandTask[0].attachments.length, 0);
    assert.equal(f.signs.length, 0);
    assert.equal(f.rows.AuditLog.length, 0);
  }
});

test('SDK error, signer failure and database failure return actionable safe diagnostics', async () => {
  const sdkError = Object.assign(new Error('provider error with sensitive response data'), { status: 413 });
  const upload = fixture([], { uploadError: sdkError });
  await assert.rejects(uploadCommandFile(upload.ctx, actor, form(png(), { kind: 'message' })), /HTTP 413 \(file exceeds the storage limit\)/);
  assert.equal(upload.rows.CommandMessage.length, 0);
  const signed = fixture([{ file_uri: 'gs://private-bucket/app/file.png' }], { signError: Object.assign(new Error('private signer rejected'), { status: 403 }) });
  await assert.rejects(uploadCommandFile(signed.ctx, actor, form(png(), { kind: 'message' })), /private storage verification failed: HTTP 403/);
  assert.equal(signed.rows.CommandMessage.length, 0);
  const invalid = fixture([{ file_uri: 'private/app/file.png' }], { signResponse: { signed_url: 'javascript:invalid' } });
  await assert.rejects(uploadCommandFile(invalid.ctx, actor, form(png(), { kind: 'message' })), /valid HTTPS signed_url/);
  const db = fixture([{ file_uri: 'private/app/file.png' }], { failSave: true });
  await assert.rejects(uploadCommandFile(db.ctx, actor, form(png(), { kind: 'task', id: 'task' }), editor), /attachment save could not be confirmed; reload before retrying: HTTP 503/);
  assert.equal(db.rows.CommandTask[0].attachments.length, 0);
});

test('role and file validation reject unauthorized uploads or mismatched bytes before storage', async () => {
  const f = fixture([]);
  await assert.rejects(uploadCommandFile(f.ctx, actor, form(png(), { kind: 'task', id: 'task' }), { ...editor, crm_role: 'Read-only Analytics' }), { status: 403 });
  await assert.rejects(uploadCommandFile(f.ctx, actor, form(new File(['bad content'], 'fake.png'), { kind: 'task', id: 'task' }), editor), { status: 422 });
  await assert.rejects(commandFileLink(f.ctx, { kind: 'task', id: 'task', file_uri: 'private/app/file.png' }, { id: 'anonymous', role: 'user' }), { status: 403 });
  assert.equal(f.uploads.length, 0);
  assert.equal(f.signs.length, 0);
  for (const ref of ['https://example.invalid/file', '//example.invalid/file', 'private/../other', 'private/%2e%2e/other', 'data:image/png;base64,AAA']) assert.equal(isPrivateFile(ref), false);
});

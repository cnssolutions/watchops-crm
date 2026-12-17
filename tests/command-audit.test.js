import test from 'node:test';
import assert from 'node:assert/strict';
import { commandPeople, effectiveLanes, personName, roleDescription } from '../src/lib/command-people.js';
import { validateCommandFile, isPrivateFile, recordFiles, MAX_COMMAND_FILE } from '../src/lib/command-file-validation.js';

test('directory combines admins and Muse accounts without credential fields or revoked accounts', () => {
  const users = [{ id: 'a', role: 'admin', full_name: 'Connor', email: 'dummy@example.test' }];
  const muses = [
    { id: 'm', role: 'manager', display_name: 'Michael', lanes: ['review'], password_hash: 'dummy' },
    { id: 'e', role: 'creative', display_name: 'Editor' },
    { id: 's', role: 'outreach', display_name: 'Sara Jane' },
    { id: 'c', role: 'outreach', display_name: 'Corsa Outreach' },
    { id: 'r', role: 'posting', revoked: true },
  ];
  const people = commandPeople(users, muses);
  assert.deepEqual(people.map((p) => p.id), ['a','muse:m','muse:e','muse:s','muse:c']);
  assert.ok(!JSON.stringify(people).includes('password_hash'));
  assert.equal(personName(people, 'muse:m'), 'Michael');
  assert.deepEqual(effectiveLanes(muses[0]), ['review','posting']);
  assert.deepEqual(effectiveLanes({ role: 'manager', lanes: ['Posting'] }), ['Posting']);
  assert.match(roleDescription(people[1]), /reviewing and approvals/);
  assert.match(roleDescription(people[2]), /photo and video/);
  assert.match(roleDescription(people[3]), /PSS outreach/);
  assert.match(roleDescription(people[4]), /The Watch Offer outreach/);
});
test('file validation accepts PNG and MP4 signatures, rejects renamed executable and oversized files', async () => {
  const png = new File([Uint8Array.from([137,80,78,71,13,10,26,10])], 'sample.png');
  const mp4 = new File([Uint8Array.from([0,0,0,24,102,116,121,112,105,115,111,109])], 'sample.mp4');
  assert.equal((await validateCommandFile(png)).type, 'image');
  assert.equal((await validateCommandFile(mp4)).type, 'video');
  await assert.rejects(validateCommandFile(new File(['<script>'], 'sample.png')), /Unsupported/);
  await assert.rejects(validateCommandFile(new File(['hello'], 'sample.html')), /Unsupported/);
  await assert.rejects(validateCommandFile(new File([new Uint8Array(MAX_COMMAND_FILE + 1)], 'sample.mp4')), /25 MB/);
});
test('only private references attached to the exact record can be selected for signing', () => {
  const f = { file_uri: 'private/sample.png', name: 'sample.png' };
  assert.equal(isPrivateFile(f.file_uri), true);
  assert.equal(isPrivateFile('https://example.test/a.png'), false);
  assert.deepEqual(recordFiles('task', { attachments: [f] }), [f]);
  assert.deepEqual(recordFiles('task', { file_url: 'https://example.test/a.png' }), []);
  assert.deepEqual(recordFiles('message', { file_uri: f.file_uri, file_name: f.name }), [f]);
  assert.deepEqual(recordFiles('asset', { finals: [f] }), [f]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptSecret, decryptSecret, hashPassword, verifyPassword, nextLockout, masterKeyConfigured, randomB64 } from '../src/lib/vault-crypto.js';

const key = randomB64(32); // dummy test key only, never a real secret

test('entry encrypts at rest and decrypts only with the master key', async () => {
  const entry = await encryptSecret('dummy-not-a-real-password', key);
  assert.ok(!entry.ciphertext.includes('dummy'));
  assert.equal(await decryptSecret(entry, key), 'dummy-not-a-real-password');
  await assert.rejects(() => decryptSecret(entry, randomB64(32)));
});

test('vault fails closed without a valid master key', async () => {
  assert.equal(masterKeyConfigured(''), false);
  assert.equal(masterKeyConfigured('short'), false);
  assert.equal(masterKeyConfigured(key), true);
  await assert.rejects(() => encryptSecret('x', ''), /VAULT_MASTER_KEY/);
});

test('muse account password is stored hashed', async () => {
  const account = await hashPassword('dummy-muse-password');
  assert.ok(!account.password_hash.includes('dummy'));
  assert.equal(await verifyPassword('dummy-muse-password', account), true);
  assert.equal(await verifyPassword('wrong-password', account), false);
});

test('lockout after 5 failures', () => {
  assert.equal(nextLockout(4, 0), null);
  assert.equal(nextLockout(5, 0), new Date(15 * 60 * 1000).toISOString());
});

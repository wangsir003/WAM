import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProviderProfiles } from './providerProfiles.mjs';

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'wam-providers-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const codexDirectory = join(directory, 'codex');
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: text => Buffer.from(text).reverse(),
    decryptString: data => data.reverse().toString()
  };
  const open = () => createProviderProfiles({ directory, codexDirectory, safeStorage });
  return { store: open(), open, directory, codexDirectory, safeStorage };
}

const one = { name: 'One', apiKey: 'dummy-key-12345', baseUrl: 'https://one.example.org' };
const two = { name: 'Two', apiKey: 'dummy-key-67890', baseUrl: 'https://two.example.org/v1' };

test('two services have separate keys and endpoint pairs, edits and restarts keep the chosen one', async t => {
  const { store, open, directory } = await setup(t);
  const cmd = (op, payload) => store.command('claude', op, payload);
  await Promise.all([cmd('save', { ...one, activate: true }), cmd('save', two)]);
  const state = await cmd('list');
  assert.equal(state.profiles.length, 2);
  assert.equal(JSON.stringify(state).includes(one.apiKey), false);
  assert.equal((await readFile(join(directory, 'provider-profiles.bin'))).includes(one.apiKey), false);
  const id = state.profiles[1].id;
  await cmd('activate', { id });
  const before = await open().activeClaude();
  assert.equal(before.apiKey, two.apiKey);
  assert.equal(before.baseUrl, two.baseUrl);
  await cmd('save', { ...two, id, name: 'New', apiKey: '' });
  const updated = await open().activeClaude();
  assert.notEqual(updated.revision, before.revision);
  assert.equal(updated.apiKey, two.apiKey);
  await assert.rejects(cmd('remove', { id }), /停用/);
  await cmd('restore');
  await cmd('remove', { id });
  assert.equal(await store.activeClaude(), null);
});

test('rejects malformed endpoints, implicit key reuse on another URL and unavailable OS protection', async t => {
  const { store, safeStorage } = await setup(t);
  for (const baseUrl of ['file:///tmp', 'invalid', 'https://u:p@domain.com', 'https://example.org?key=x']) {
    await assert.rejects(store.command('claude', 'save', { ...one, baseUrl }));
  }
  const state = await store.command('claude', 'save', one);
  await assert.rejects(store.command('claude', 'save', { id: state.profiles[0].id, baseUrl: two.baseUrl }), /重新输入/);
  safeStorage.isEncryptionAvailable = () => false;
  await assert.rejects(store.command('codex', 'save', two), /系统密钥保护/);
});

test('legacy WAM data migrates once without changing Codex, password controls explicit reveal', async t => {
  const { directory, store, codexDirectory } = await setup(t);
  const legacy = { baseUrl: one.baseUrl, apiKeys: [{ token: one.apiKey }, { token: two.apiKey }], selectedKeyIndex: 1 };
  await store.migrate({ claude: JSON.stringify(legacy), security: JSON.stringify({password: 'hello'}) });
  await store.migrate({ claude: JSON.stringify(legacy) });
  const state = await store.command('claude', 'list');
  assert.equal(state.profiles.length, 2);
  assert.equal((await store.activeClaude()).apiKey, two.apiKey);
  await writeFile(join(directory, 'chatgpt-config.json'), JSON.stringify(legacy));
  const codex = await store.command('codex', 'list');
  assert.equal(codex.activeId, null);
  const id = codex.profiles[1].id;
  await assert.rejects(store.command('codex', 'reveal', { id }), /密码/);
  assert.equal((await store.command('codex', 'reveal', { id, password: 'hello' })).apiKey, two.apiKey);
  await assert.rejects(readFile(join(codexDirectory, 'auth.json')), { code: 'ENOENT' });
});

test('Codex activation, switching and restoration preserve the previous login and unrelated settings', async t => {
  const { store, codexDirectory, open } = await setup(t);
  const config = join(codexDirectory, 'config.toml');
  const auth = join(codexDirectory, 'auth.json');
  await mkdir(codexDirectory);
  const original = '{"auth_mode":"chatgpt","tokens":{"access_token":"fixture"}}';
  await writeFile(auth, original);
  await writeFile(config, '# example\nmodel = "test"\n');
  await store.command('codex', 'save', { ...one, activate: true });
  const result = await store.command('codex', 'save', { ...two, activate: true });
  assert.equal(JSON.stringify(result).includes('fixture'), false);
  assert.ok((await readFile(config, 'utf8')).includes(two.baseUrl));
  assert.equal(JSON.parse(await readFile(auth, 'utf8')).OPENAI_API_KEY, two.apiKey);
  await open().command('codex', 'restore');
  assert.equal(await readFile(auth, 'utf8'), original);
  assert.equal(await readFile(config, 'utf8'), '# example\nmodel = "test"\n');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseTOML, getStaticTOMLValue } from 'toml-eslint-parser';
import { applyCodexProvider } from './codexProvider.mjs';

const first = { baseUrl: 'https://first.example/v1', apiKey: 'fake-first' };
const second = { baseUrl: 'https://second.example/v1/', apiKey: 'fake-second' };
const originalAuth = ' { "auth_mode": "chatgpt", "tokens": { "access_token": "fixture", "refresh_token": "original" } }\r\n';
const originalConfig = [
  '\uFEFF# Example',
  '"model_provider" = \'company\' # keep',
  'profile = "old"',
  'forced_login_method = "chatgpt"',
  'cli_auth_credentials_store = "keyring"',
  'model = "gpt-5"',
  '[model_providers.company]',
  'name = "Company"',
  'base_url = "https://company.example/v1"',
  '[profiles.old]',
  'model_provider = "company"',
  ''
].join('\r\n');

async function fixture(t, config = originalConfig, auth = originalAuth) {
  const directory = await mkdtemp(join(tmpdir(), 'wam-provider-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const write = (name, value) => writeFile(join(directory, name), value);
  if (config !== null) await write('config.toml', config);
  if (auth !== null) await write('auth.json', auth);
  return {
    directory,
    apply: (...args) => applyCodexProvider(directory, ...args),
    config: () => readFile(join(directory, 'config.toml'), 'utf8'),
    auth: () => readFile(join(directory, 'auth.json'), 'utf8'),
    write
  };
}

test('switch from ChatGPT and a different default provider, preserving all original bytes', async t => {
  const env = await fixture(t);
  const recovery = await env.apply(first);
  assert.ok(!JSON.stringify(recovery).includes(first.apiKey));
  const config = getStaticTOMLValue(parseTOML((await env.config()).slice(1)));
  assert.equal(config.openai_base_url, first.baseUrl);
  assert.equal(config.model_provider, 'openai');
  assert.equal(config.cli_auth_credentials_store, 'file');
  assert.equal(config.forced_login_method, 'api');
  assert.equal(Object.hasOwn(config, 'profile'), false);
  assert.equal(config.profiles.old.model_provider, 'company');
  assert.equal(config.model_providers.company.base_url, 'https://company.example/v1');
  assert.deepEqual(JSON.parse(await env.auth()), { auth_mode: 'apikey', OPENAI_API_KEY: first.apiKey });
  const next = await env.apply(second, JSON.parse(JSON.stringify(recovery)));
  assert.ok((await env.config()).includes('https://second.example/v1"'));
  assert.equal(JSON.parse(await env.auth()).OPENAI_API_KEY, second.apiKey);
  assert.equal(await env.apply(null, next), null);
  assert.equal(await env.config(), originalConfig);
  assert.equal(await env.auth(), originalAuth);
  assert.deepEqual((await readdir(env.directory)).sort(), ['auth.json', 'config.toml']);
});

test('fresh profile restores absence of both files and preserves unrelated settings', async t => {
  const env = await fixture(t, null, null);
  await env.write('other.json', 'keep');
  const recovery = await env.apply(first);
  await env.apply(null, recovery);
  assert.deepEqual(await readdir(env.directory), ['other.json']);
  assert.equal(await env.apply(null, null), null);
});

test('external edits to unrelated settings survive switching and restoring', async t => {
  const env = await fixture(t);
  const recovery = await env.apply(first);
  const edit = text => text.replace('gpt-5', 'gpt-5.2') + '\r\n[projects.demo]\r\ntrust_level="trusted"\r\n';
  await env.write('config.toml', edit(await env.config()));
  const next = await env.apply(second, recovery);
  await env.apply(null, next);
  assert.equal(await env.config(), edit(originalConfig));
  assert.equal(await env.auth(), originalAuth);
});

test('managed endpoint or external login changes prevent both restore and activation', async t => {
  const env = await fixture(t);
  const recovery = await env.apply(first);
  const active = await env.config();
  const external = active.replace(first.baseUrl, 'http://localhost:5000');
  await env.write('config.toml', external);
  await assert.rejects(env.apply(second, recovery), /外部修改/);
  assert.equal(await env.config(), external);
  await env.write('config.toml', active);
  await env.write('auth.json', '{"changed":"fixture"}');
  await assert.rejects(env.apply(null, recovery), /外部修改/);
  assert.equal(await env.auth(), '{"changed":"fixture"}');
  assert.equal(await env.config(), active);
});

test('interrupted activation and interrupted restore use the encrypted pre-write recovery record', async t => {
  const env = await fixture(t);
  let pending;
  const recovery = await env.apply(first, null, async state => {
    assert.equal(await env.auth(), originalAuth);
    assert.equal(await env.config(), originalConfig);
    pending = JSON.parse(JSON.stringify(state));
  });
  const other = await fixture(t);
  await assert.rejects(other.apply(null, recovery), /不匹配/);
  await env.apply(null, pending);
  assert.equal(await env.auth(), originalAuth);
  const next = await env.apply(second);
  await env.apply(null, next, async state => { pending = state; });
  assert.equal(await env.apply(null, pending), null);
  assert.equal(await env.config(), originalConfig);
  assert.equal(await env.auth(), originalAuth);
});

test('failed persistence and concurrent changes abort before the first replacement', async t => {
  const env = await fixture(t);
  await assert.rejects(env.apply(first, null, async () => { throw new Error('storage unavailable'); }), /unavailable/);
  assert.equal(await env.config(), originalConfig);
  assert.equal(await env.auth(), originalAuth);
  await assert.rejects(env.apply(first, null, () => env.write('auth.json', '{"external":true}')), /外部修改/);
  assert.equal(await env.config(), originalConfig);
  assert.equal(await env.auth(), '{"external":true}');
});

test('invalid URLs, keys and malformed TOML fail without disclosing input in errors', async t => {
  const env = await fixture(t, 'broken = "sensitive');
  for (const profile of [first, { ...first, apiKey: 'sensitive\nbad' }, { ...first, baseUrl: 'https://host/?key=sensitive' }]) {
    await assert.rejects(env.apply(profile), e => !e.message.includes('sensitive'));
  }
  assert.equal(await env.config(), 'broken = "sensitive');
  assert.equal(await env.auth(), originalAuth);
});

test('I/O failure replacing auth after the address was changed rolls back both files', async t => {
  const env = await fixture(t);
  const rename = fs.rename;
  let calls = 0;
  const failure = t.mock.method(fs, 'rename', async (from, to) => {
    if (++calls === 3) throw new Error('simulated disk error');
    return rename(from, to);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(env.apply(first), /已回滚/);
    assert.equal(calls, 5);
    assert.equal(await env.auth(), originalAuth);
    assert.equal(await env.config(), originalConfig);
    assert.deepEqual((await readdir(env.directory)).sort(), ['auth.json', 'config.toml']);
  } finally {
    failure.mock.restore();
    syncBuiltinESMExports();
  }
});

test('partially rolled back operation can be restored from the staged recovery record', async t => {
  const env = await fixture(t);
  const rename = fs.rename;
  let calls = 0;
  let pending;
  const failure = t.mock.method(fs, 'rename', async (from, to) => {
    if (++calls >= 3) throw new Error('simulated disk error');
    return rename(from, to);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(env.apply(first, null, state => { pending = state; }), e => !!e.recoveryRequired);
  } finally {
    failure.mock.restore();
    syncBuiltinESMExports();
  }
  assert.ok(!(await env.auth()).includes('original'));
  assert.equal(await env.apply(null, pending), null);
  assert.equal(await env.auth(), originalAuth);
  assert.equal(await env.config(), originalConfig);
});

test('reserved built-in OpenAI provider conflicts are detected before credentials change', async t => {
  const env = await fixture(t, '[model_providers.openai]\nname = "Unsupported"');
  await assert.rejects(env.apply(first), /内置服务名/);
  assert.equal(await env.auth(), originalAuth);
});

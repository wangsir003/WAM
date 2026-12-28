import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtemp, readdir, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { activateClaudeScript, startClaudeScript, createClaudeLauncher, claudeEnvironment, isClaudeModelId } from './claudeLaunch.mjs';

const provider = {
  id: 'a', revision: 'v1', baseUrl: 'https://api.example.test', authMode: 'token', apiKey: 'fake-key-$(&)',
  models: [
    { id: 'sonnet', name: 'A $(throw 1)', description: 'one', color: 'green', effort: 'low' },
    { id: 'test/opus-4.6[1m]', name: 'B " ; $(throw 1)', description: 'two', color: 'gold', effort: 'high' }
  ]
};

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "wam-claude-'$[a]-"));
  t.after(async () => {
    for (const name of await readdir(dir)) await unlink(join(dir, name));
    await rmdir(dir);
  });
  return dir;
}

function mockProcess(exe, args, { env }, fail = false) {
  const child = new EventEmitter();
  child.unref = () => {};
  if (fail) queueMicrotask(() => child.emit('error', new Error('unavailable')));
  else writeFileSync(env.WAM_CLAUDE_LOCK, '123|' + args.at(-1) + '|345|678');
  return child;
}

test('credentials are isolated by mode, including case-insensitive Windows variables', () => {
  const base = { Path: 'path', anthropic_api_key: 'old', ANTHROPIC_AUTH_TOKEN: 'old', CLAUDE_CODE_OAUTH_TOKEN: 'old' };
  const token = claudeEnvironment(provider, base);
  assert.equal(token.ANTHROPIC_AUTH_TOKEN, provider.apiKey);
  assert.equal(token.ANTHROPIC_API_KEY, undefined);
  assert.equal(token.anthropic_api_key, undefined);
  assert.equal(token.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  const key = claudeEnvironment({ ...provider, authMode: 'apiKey' }, base);
  assert.equal(key.ANTHROPIC_API_KEY, provider.apiKey);
  assert.equal(key.ANTHROPIC_AUTH_TOKEN, undefined);
  assert.equal(key.ANTHROPIC_BASE_URL, provider.baseUrl);
  assert.equal(key.Path, 'path');
  assert.equal(base.ANTHROPIC_AUTH_TOKEN, 'old');
});

test('concurrent launches reuse one window, with separate locks for each provider and revision', async t => {
  const dir = await fixture(t);
  const calls = [];
  const activated = [];
  const launch = createClaudeLauncher({
    claudeScripts: dir, locks: dir, activateWindow: async lock => activated.push(lock),
    startProcess(exe, args, opts) {
      calls.push({ exe, args, opts });
      return mockProcess(exe, args, opts);
    }
  });
  const results = await Promise.all([launch(dir, provider), launch(dir, provider)]);
  assert.ok(results.every(result => result.success));
  assert.equal(calls.length, 1);
  const { exe, args, opts } = calls[0];
  assert.equal(exe, 'wt.exe');
  assert.ok(args.includes('--inheritEnvironment'));
  assert.equal(opts.shell, false);
  assert.equal(opts.env.ANTHROPIC_AUTH_TOKEN, provider.apiKey);
  assert.deepEqual(JSON.parse(opts.env.WAM_CLAUDE_MODELS), provider.models);
  assert.equal((await launch(dir, provider)).reused, true);
  assert.equal(activated[0].hwnd, '345');
  await launch(dir, { ...provider, id: 'b' });
  await launch(dir, { ...provider, revision: 'v2', apiKey: 'another-fake-key' });
  assert.equal(calls.length, 3);
  assert.equal(activated.length, 1);
  assert.equal(calls[2].opts.env.ANTHROPIC_AUTH_TOKEN, 'another-fake-key');
  assert.equal(new Set(calls.map(c => c.opts.env.WAM_CLAUDE_LOCK)).size, 3);
  for (const name of await readdir(dir)) {
    const content = await readFile(join(dir, name), 'utf8');
    assert.ok(!content.includes(provider.apiKey) && !content.includes('another-fake-key'));
    assert.ok(!content.includes(provider.models[0].name) && !content.includes(provider.baseUrl));
  }
  assert.ok(!JSON.stringify(args).includes(provider.apiKey));
});

test('an unavailable Windows Terminal falls back to a detached PowerShell with the same credentials', async t => {
  const dir = await fixture(t);
  const calls = [];
  const launch = createClaudeLauncher({
    claudeScripts: dir, locks: dir, startProcess(exe, args, opts) {
      calls.push({ exe, args, opts });
      return mockProcess(exe, args, opts, exe === 'wt.exe');
    }
  });
  assert.equal((await launch(dir, provider)).success, true);
  assert.deepEqual(calls.map(c => c.exe), ['wt.exe', 'powershell.exe']);
  assert.equal(calls[1].opts.env.ANTHROPIC_AUTH_TOKEN, provider.apiKey);
  assert.equal(calls[1].opts.detached, true);
  assert.notEqual(calls[0].opts.env.WAM_CLAUDE_SESSION, calls[1].opts.env.WAM_CLAUDE_SESSION);
});

test('missing profiles and unsafe command arguments never reach a shell', async () => {
  for (const bad of ['--help', 'x&y', 'xx%X%', 'cmd|more', 'x;y', 'a b', 'a$(whoami)']) assert.equal(isClaudeModelId(bad), false);
  const launch = createClaudeLauncher({ startProcess: () => assert.fail('unexpected process') });
  assert.equal((await launch('.', null)).success, false);
  assert.equal((await launch('.', { ...provider, models: [{ id: '--help' }] })).success, false);
});

test('Windows PowerShell parses both scripts and passes the selected model and effort to a fake CLI', {
  skip: process.platform !== 'win32'
}, async t => {
  const dir = await fixture(t);
  const script = join(dir, 'fixture.ps1');
  const lock = join(dir, 'fixture.lock');
  const stub = [
    'function Read-Host { return "2" }',
    'function Clear-Host {}',
    'function Add-Type { throw "skip native window discovery" }',
    'function Invoke-WamTestCli { Write-Output ($args -join ",") }',
    '$parseErrors = $null',
    '$null = [System.Management.Automation.Language.Parser]::ParseInput($env:WAM_TEST_ACTIVATE, [ref]$null, [ref]$parseErrors)',
    'if ($parseErrors) { throw $parseErrors[0] }'
  ].join('\n');
  const source = startClaudeScript.replace('  claude --model', '  Invoke-WamTestCli --model');
  assert.doesNotMatch(source, /^\s*claude /m);
  await writeFile(script, '\uFEFF' + stub + '\n' + source);
  await writeFile(lock, 'PENDING|' + script);
  const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
    shell: false, windowsHide: true, timeout: 15000, encoding: 'utf8',
    env: {
      ...claudeEnvironment(provider), WAM_CLAUDE_PROJECT: dir, WAM_CLAUDE_LOCK: lock,
      WAM_CLAUDE_SESSION: 'fixture.ps1', WAM_TEST_ACTIVATE: activateClaudeScript
    }
  });
  assert.ok(output.includes('--model,test/opus-4.6[1m],--effort,high,--permission-mode,acceptEdits'));
  assert.ok(!output.includes(provider.apiKey));
  assert.deepEqual(await readdir(dir), ['fixture.ps1']);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRobotNotes, mergeNotes, readNotesFile } from './robotNotes.mjs';
import { exchangeRobotNotes } from './robotNotesGit.mjs';

const password = 'test-only-notes-123';
const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: text => Buffer.from(text),
  decryptString: data => data.toString()
};
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wam-notes-test-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  return root;
}

test('edits survive reinstall, backup damage, history restore and stale edits', async t => {
  const directory = await fixture(t);
  const open = () => createRobotNotes({directory, safeStorage});
  const store = open();
  await store.edit({number:34, previous:'', text:' 济南西站-6号 '});
  const first = (await store.history())[0];
  const exported = join(directory, 'export.json');
  await store.exportTo(exported);
  assert.deepEqual(JSON.parse(await readFile(exported, 'utf8')), {version:1,notes:{34:'济南西站-6号'}});
  const next = open();
  await next.edit({number:34, previous:'济南西站-6号', text:'济南东站-6号'});
  await assert.rejects(next.edit({number:34, previous:'济南西站-6号', text:'旧'}), /已更新/);
  await next.edit({number:0, previous:'', text:'北京站-6号'});
  await writeFile(join(directory,'robot-notes.json'),'{');
  const recovered = await open().read();
  assert.ok(recovered.warning);
  assert.deepEqual(recovered.notes,{0:'北京站-6号',34:'济南东站-6号'});
  const notes = await next.preview(first.name);
  assert.deepEqual(notes,(await readNotesFile(exported)).notes);
  const merged = await next.restore({notes,previous:recovered.notes});
  assert.deepEqual(merged.notes,{0:'北京站-6号',34:'济南西站-6号'});
  await assert.rejects(next.restore({notes,previous:recovered.notes,replace:true}),/已更新/);
  assert.deepEqual((await next.restore({notes,previous:merged.notes,replace:true})).notes,notes);
  await assert.rejects(next.preview('../robot-notes.json'));
});

test('reject invalid imports atomically, keep previous entries when a backup is malformed', async t => {
  const directory = await fixture(t);
  const store = createRobotNotes({directory,safeStorage});
  const previous = {0:'原备注'};
  await store.edit({number:0,text:'原备注',previous:''});
  for (const notes of [{1:'ok',1000:'bad'},[],{1:42},{1:''},{'04':'bad'},{1:'bad\nrow'},{1:'x'.repeat(121)}]) {
    await assert.rejects(store.restore({previous,notes}));
    assert.deepEqual((await store.read()).notes,previous);
  }
  for (let i = 1; i < 34; i++) await store.edit({number:i,text:'站点'+i,previous:''});
  assert.equal((await store.history()).length,30);
});

test('parallel WAM instances preserve separate edits and reject a stale edit of the same robot', async t => {
  const directory = await fixture(t);
  const windows = Array.from({ length: 4 }, () => createRobotNotes({ directory, safeStorage }));
  await Promise.all(windows.map((store, number) => store.edit({ number, previous: '', text: '站点' + number })));
  assert.deepEqual((await windows[0].read()).notes, { 0: '站点0', 1: '站点1', 2: '站点2', 3: '站点3' });
  const attempts = await Promise.allSettled(windows.map((store, i) =>
    store.edit({ number: 0, previous: '站点0', text: '修改' + i })));
  assert.equal(attempts.filter(x => x.status === 'fulfilled').length, 1);
  for (const entry of attempts.filter(x => x.status === 'rejected')) assert.match(entry.reason.message, /已更新/);
  assert.equal((await windows[1].history()).length, 5);
});

test('a late sync cannot replace another window’s newer sync result', async t => {
  const directory = await fixture(t);
  const remote = text => JSON.stringify({ version: 1, notes: { 34: text } });
  const fast = createRobotNotes({ directory, safeStorage, exchange: async (_, merge) => merge(remote('新版本')) });
  const slow = createRobotNotes({ directory, safeStorage, exchange: async (_, merge) => {
    merge(remote('旧版本'));
    await fast.sync({ password });
  }});
  await assert.rejects(slow.sync({ password }), /其他窗口/);
  const current = await slow.read();
  assert.equal(current.notes[34], '新版本');
  assert.equal(current.pending, false);
});

test('damaged files without history are preserved when recovering from a verified backup', async t => {
  const directory = await fixture(t);
  const primary = join(directory, 'robot-notes.json');
  await writeFile(primary, '{bad');
  const store = createRobotNotes({ directory, safeStorage });
  await assert.rejects(store.read(), /恢复/);
  await assert.rejects(store.edit({number: 0, previous: '', text: 'new'}), /恢复/);
  await assert.rejects(store.restore({previous:{}, notes:{1: null}}));
  assert.equal(await readFile(primary, 'utf8'), '{bad');
  await store.restore({previous:{}, notes:{1:'restored'}});
  assert.equal((await store.read()).notes[1], 'restored');
  const archived = (await readdir(directory)).find(name => name.includes('.damaged-'));
  assert.equal(await readFile(join(directory, archived), 'utf8'), '{bad');
});

test('three-way merge handles deletions, competing edits, and changed conflict choices', () => {
  const base = {0:'a',1:'b',2:'c',3:'d'};
  const left = {0:'a',2:'C',3:'left',4:'local'};
  const right = {1:'b',2:'c',3:'right',5:'remote'};
  const { conflicts } = mergeNotes(base,left,right);
  assert.deepEqual(conflicts,[{number:3,local:'left',remote:'right'}]);
  const choices = {3:{...conflicts[0],use:'remote'}};
  assert.deepEqual(mergeNotes(base,left,right,choices),{notes:{2:'C',3:'right',4:'local',5:'remote'}, conflicts:[]});
  assert.equal(mergeNotes(base,left,{...right,3:'again'},choices).conflicts.length,1);
});

test('a slow sync does not block a new save, offline changes remain pending after restart', async t => {
  const directory = await fixture(t);
  let start,finish;
  const begun = new Promise(r=>{start=r});
  const done = new Promise(r=>{finish=r});
  const exchange = async (_,merge) => { merge(null); start(); await done; };
  const store = createRobotNotes({directory,safeStorage,exchange});
  await store.edit({number:34,previous:'',text:'first'});
  const syncing = store.sync({password});
  await begun;
  await store.edit({number:34,previous:'first',text:'newer'});
  finish();
  assert.equal((await syncing).pending,true);
  const offline = createRobotNotes({directory,safeStorage,exchange:async()=>{throw new Error('offline')}});
  await assert.rejects(offline.sync(),/offline/);
  const result = await offline.read();
  assert(result.configured && result.pending);
  assert.equal(result.notes[34],'newer');
});

test('isolated Git branch stores only encrypted JSON, restores to a fresh machine and rejects bad passwords', async t => {
  const directory = await fixture(t);
  const remote = join(directory,'remote.git');
  const git = (...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true}).trim();
  git('init','-q','--bare',remote);
  const exchange = (secret,merge)=>exchangeRobotNotes(secret,merge,remote);
  const machine = name => createRobotNotes({ directory:join(directory,name), safeStorage, exchange });
  const a = machine('a'), b = machine('b');
  await a.edit({ number:34, text:'济南西站-6号', previous:'' });
  assert.equal((await a.sync({password})).pending,false);
  const content = git('--git-dir',remote,'show','wam-robot-notes:robot-notes.json');
  assert(!content.includes('济南') && !content.includes(password));
  assert.ok(JSON.parse(content).payload);
  await assert.rejects(b.sync({password:'bad-password-000'}),/口令/);
  assert.equal((await b.read()).configured,false);
  assert.equal((await b.sync({password})).notes[34],'济南西站-6号');
  await a.edit({number:0,previous:'',text:'北京站-1号'});
  await a.sync();
  await b.edit({number:34,previous:'济南西站-6号',text:'济南西站-8号'});
  assert.equal((await b.sync()).notes[0],'北京站-1号');
  await a.edit({number:34,previous:'济南西站-6号',text:''});
  const conflicts = (await a.sync()).conflicts;
  assert.equal(conflicts[0].remote,'济南西站-8号');
  await a.sync({choices:{34:{...conflicts[0],use:'local'}}});
  assert.deepEqual((await b.sync()).notes,{0:'北京站-1号'});
  assert.equal((await b.disable()).configured,false);
  assert.equal(git('--git-dir',remote,'rev-list','--count','wam-robot-notes'),'4');
});

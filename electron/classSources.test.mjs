import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { readClassSource, scanClassSources } from './classSources.mjs';

async function fixture(t) {
  const temp = await mkdtemp(join(tmpdir(), 'wam-classes-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, 'Android Demo');
  await mkdir(root);
  async function save(relativePath, text) {
    const path = join(root, relativePath);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
    return path;
  }
  return { root, save };
}

test('class search indexes every module and variant once, retaining duplicate class names', async t => {
  const { root, save } = await fixture(t);
  const java = await save('src/main/java/com/example/Adapter.java', 'package com.example; class Adapter {}');
  const kt = await save('nested/lib/src/demo/kotlin/ui/Adapter.kt', 'package com.example\nclass Adapter');
  await save('app/src/test/java/com/build/Model.kt', 'package com.build\nclass Model');
  await save('app/src/main/kotlin/Extra.kt', 'package foo\nfun String.suffix() = this');
  await save('src/legacy/Bare.java', 'public class Bare {}');
  for (const dir of ['app/build', '.git', '.gradle', 'app/src/main/assets', 'nested/lib/src/main/res', 'node_modules']) {
    await save(dir + '/Hide.kt', 'class Hidden');
  }

  const classes = await scanClassSources(root);
  assert.equal(classes.length, 5);
  const adapters = classes.filter(item => item.className === 'com.example.Adapter');
  assert.deepEqual(adapters.map(item => item.filePath), [kt, java]);
  assert.deepEqual(adapters.map(item => item.sourceRoot), ['nested/lib/src/demo/kotlin', 'src/main/java']);
  assert.equal(adapters[0].relativePath, 'nested/lib/src/demo/kotlin/ui/Adapter.kt');
  assert.ok(classes.some(item => item.className === 'com.build.Model'));
  assert.ok(classes.some(item => item.className === 'foo.Extra'));
  assert.ok(classes.some(item => item.className === 'Bare' && item.sourceRoot === 'src'));
});

test('top-level Kotlin declarations and line numbers ignore literals, nested types and references', async t => {
  const { root, save } = await fixture(t);
  const file = await save('app/src/main/kotlin/Models.kt', [
    '/* package decoy; /* nested */ class NotAClass */',
    'package ui.`when`',
    'val ref = SomeActivity::class',
    'val text = """object Decoy {',
    'class Invisible"""',
    '// class Another',
    'data class Robot(val name: String) { class Inner }',
    'sealed interface Status',
    'object Online : Status',
    'annotation class Flag',
    'enum class Color { Red, Green }',
    'val obj = object : Status {}',
    'typealias 机器人 = Robot'
  ].join('\r\n'));
  const classes = await scanClassSources(root);
  assert.ok(classes.every(item => item.filePath === file));
  assert.deepEqual(Object.fromEntries(classes.map(item => [item.className, item.line])), {
    'ui.when.Robot': 7, 'ui.when.Status': 8, 'ui.when.Online': 9,
    'ui.when.Flag': 10, 'ui.when.Color': 11, 'ui.when.机器人': 13
  });
});

test('Java interfaces, records, enums and package names are derived from declarations', async t => {
  const { root, save } = await fixture(t);
  await save('src/main/java/x/Names.java', [
    'package sample /* annotation */ .ui;',
    '@Config(type = Foo.class) public interface Display {}',
    'record Key(int id) {}',
    'enum Type { A, B }',
    '@interface Flag {}'
  ].join('\n'));
  const classes = await scanClassSources(root);
  assert.deepEqual(classes.map(c => c.className), ['sample.ui.Display', 'sample.ui.Flag', 'sample.ui.Key', 'sample.ui.Type']);
});

test('preview reads only bounded plain source files within the project', async t => {
  const { root, save } = await fixture(t);
  const file = await save('src/Robot.kt', '\uFEFFclass Robot // 示例');
  assert.equal(await readClassSource(root, file), 'class Robot // 示例');
  assert.equal(await readClassSource(root, 'src/Robot.kt'), 'class Robot // 示例');
  const other = await save('../Android Demo-other/Outside.java', 'class Outside {}');
  await assert.rejects(readClassSource(root, other), /当前项目/);
  await assert.rejects(readClassSource(root, '../Android Demo-other/Outside.java'), /当前项目/);
  await assert.rejects(readClassSource(root, 'local.properties'), /Java/);
  await assert.rejects(readClassSource(root, 'src/file:stream.kt'), /当前项目/);
  await assert.rejects(readClassSource(root, await save('src/Binary.java', 'a\0b')), /二进制/);
  await assert.rejects(readClassSource(root, await save('src/Large.kt', 'x'.repeat(2 * 1024 * 1024 + 1))), /2 MiB/);
  assert.equal((await scanClassSources(root)).length, 1);
});

test('scanner and preview refuse directory links and junctions', async t => {
  const { root, save } = await fixture(t);
  const file = await save('../external/Secret.kt', 'class Secret');
  await symlink(dirname(file), join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.deepEqual(await scanClassSources(root), []);
  await assert.rejects(readClassSource(root, 'linked/Secret.kt'), /链接/);
});

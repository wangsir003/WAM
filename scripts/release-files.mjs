// Prepare the two small companion files uploaded alongside the Windows packages.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assetName, parseRelease } from '../electron/appUpdate.mjs';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const folder = process.argv[2] || 'pkg/release';
const assets = [];
for (const portable of [true, false]) {
  const name = assetName(version, portable);
  const path = join(folder, name);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  assets.push({ name, size: (await stat(path)).size, digest: 'sha256:' + hash.digest('hex') });
}

const tag_name = 'v' + version;
const body = await readFile(`docs/releases/${tag_name}.md`, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return '';
});
const manifest = { tag_name, prerelease: version.includes('-'), body: body.trim(), assets };
if (!manifest.prerelease) {
  for (const portable of [true, false]) {
    if (!parseRelease(manifest, '0.0.0', portable)?.hash) throw new Error('更新清单缺少有效的安装包');
  }
}
const sums = assets.map(file => file.digest.slice(7) + '  ' + file.name + '\n').join('');
await writeFile(join(folder, 'wam-update.json'), JSON.stringify(manifest, null, 2) + '\n');
await writeFile(join(folder, 'SHA256SUMS.txt'), sums);
console.log(sums);

// Explicit offline sync. Validate every source before changing any local file.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { checkPixels, destination, files, inventory, localMotion, posterPixels, sha, source, verifyStudio } from './persona-atlases.mjs';

const [artwork, option, extra] = process.argv.slice(2);
if (!artwork || (option && option !== '--check') || extra) {
  throw Error('Usage: node scripts/vendor-motion.mjs <local Artwork checkout> [--check]');
}
const root = resolve(artwork, source);
const {version} = JSON.parse(await readFile(resolve(artwork, 'studio/system.json'), 'utf8'));
const verify = verifyStudio(JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8')), version);
const validated = new Map();
const posters = {};
function ffmpeg(input, args) {
  const result = spawnSync('ffmpeg', ['-v', 'error', '-xerror', ...args, 'pipe:1'],
    {input, maxBuffer: 9 * 1024 * 1024, windowsHide: true});
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr.toString());
  return result.stdout;
}
const pins = await inventory(root, version, (bytes, file) => {
  verify(bytes, file);
  if (option) return;
  const rgba = ffmpeg(bytes, ['-f', 'webp_pipe', '-i', 'pipe:0', '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo']);
  checkPixels(rgba, file);
  validated.set(file, bytes);
  const poster = file.replace('.webp', '.png');
  const still = ffmpeg(posterPixels(rgba, file), ['-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', '128x128',
    '-i', 'pipe:0', '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe']);
  posters[poster] = sha(still);
  validated.set(poster, still);
});
if (!option) {
  for (const [file, bytes] of validated) {
    const target = join(destination, file);
    await mkdir(dirname(target), {recursive: true});
    await writeFile(target, bytes);
  }
  await writeFile(join(destination, 'manifest.json'), JSON.stringify({...pins, posters}, null, 2) + '\n');
}
const {posters: localPosters, ...local} = await localMotion();
assert.deepEqual(local, pins, 'Local motion differs from Artwork');
if (!option) assert.deepEqual(localPosters, posters);
console.log(`DCC Buddy · Studio ${version} · ${files.length} motion atlases verified`);

// Explicit offline sync. Never fetch a branch or edit the source checkout.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const [artwork, option] = process.argv.slice(2);
if (!artwork || (option && option !== '--check')) throw Error('Usage: node scripts/vendor-hosts.mjs <artwork checkout> [--check]');
const dir = resolve(artwork, 'studio/ui/hosts');
const read = async file => (await readFile(file, 'utf8')).replaceAll('\r\n','\n');
const data = await read(resolve(dir, 'profiles.json'));
const sha = createHash('sha256').update(data).digest('hex');
const identityHash = createHash('sha256').update(await read(resolve(dir, 'assistants.json'))).digest('hex');
const files = await Promise.all([
  ['HostTheme.ts','src/conversation/HostTheme.ts'],
  ['host.css','src/conversation/host.css'],
  ['sources.md','docs/host-sources.md'],
].map(async ([file, target]) => ({
  file, value: await read(resolve(dir, file)), destination: new URL('../' + target, import.meta.url),
})));
assert.ok(files[0].value.includes(sha) && files[0].value.includes(identityHash), 'Regenerate the Studio host theme before syncing');
for (const {file, value, destination} of files) {
  if (option) assert.equal(await read(destination), value, 'Host theme drift: ' + file);
  else await writeFile(destination, value);
  console.log(file, createHash('sha256').update(value).digest('hex'));
}

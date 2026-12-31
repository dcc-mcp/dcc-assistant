import { appendFile, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { destination, files, localMotion, posters } from '../../scripts/persona-atlases.mjs';
import { build } from 'esbuild';
import postcss from 'postcss';

// Literal URL expressions let Vite rewrite every file for a relative-base host.
// Only the selected resolver runs. Keep the 30 sheets out of JS and SSR preloads.
const pins = await localMotion();
if (!pins) throw new Error('Sync the DCC Buddy atlases before packaging the workbench');
const entries = [];
for (const file of [...files, ...posters]) {
  const target = join('dist/motion', file);
  await mkdir(dirname(target), {recursive: true});
  await copyFile(join(destination, file), target);
  entries.push(`  "${file}": () => new URL("./${file}", import.meta.url).href,`);
}
await copyFile(join(destination, 'manifest.json'), 'dist/motion/manifest.json');
await writeFile('dist/motion/index.js', [
  'const sheets = {', ...entries, '};',
  'export function motionFor(profile, state) {',
  '  return sheets[profile + "/" + state + ".webp"]?.();',
  '}',
  'export function posterFor(profile, state) {',
  '  return sheets[profile + "/" + state + ".png"]?.();',
  '}', '',
].join('\n'));

// Only static fallback poses use data URLs.
const bundle = await build({
  entryPoints: ['src/index.ts'], outfile: 'dist/index.js', bundle: true, write: false,
  format: 'esm', target: 'es2022', jsx: 'automatic', packages: 'external',
  external: ['./motion/index.js'],
  loader: { '.webp': 'dataurl', '.svg': 'dataurl' },
});
const js = bundle.outputFiles.find(file => file.path.endsWith('.js'));
const css = bundle.outputFiles.find(file => file.path.endsWith('.css'));
if (!js || !css) throw new Error('Missing personal workbench script or persona stylesheet');
await writeFile('dist/index.js', js.contents);
await copyFile(new URL('../../docs/host-sources.md', import.meta.url), 'dist/host-sources.md');
await mkdir('dist/licenses', {recursive: true});
for (const module of ['agent-ui', 'icons']) {
  await copyFile(`node_modules/@auroraview/${module}/LICENSE`, `dist/licenses/auroraview-${module}-MIT.txt`);
}
// Only bring the two shared component families into the standalone scope.
const componentStyles = postcss.root();
for (const sheet of ['streaming-cards', 'message-rich']) {
  const url = new URL(import.meta.resolve(`@auroraview/agent-ui/${sheet}.css`));
  componentStyles.append(postcss.parse(await readFile(url, 'utf8')));
}
componentStyles.append(await readFile(new URL('../../src/conversation/activity-dots.css', import.meta.url), 'utf8'));
componentStyles.walkComments(comment => comment.remove());
componentStyles.walkAtRules('keyframes', rule => {
  if (!rule.params.startsWith('av-agent-dot-')) rule.remove();
});
componentStyles.walkRules(rule => {
  if (rule.parent.type === 'atrule' && rule.parent.name === 'keyframes') return;
  const selectors = rule.selectors.filter(selector => /^\.av-(?:agent-dots?\b|artifact-)/.test(selector));
  if (selectors.length) rule.selectors = selectors.map(selector => '.dcc-personal-workbench ' + selector);
  else rule.remove();
});
componentStyles.walkAtRules(rule => { if (!rule.nodes?.length) rule.remove(); });
const scoped = css.text.replace(/(^[ \t]*|,\s*)\.dc-persona\b/gm, '$1.dcc-personal-workbench .dc-persona');
const hosts = await readFile(new URL('../../src/host-palette.css', import.meta.url), 'utf8');
const panel = hosts.replaceAll('[data-dcc-host', '.dcc-personal-workbench[data-dcc-host');
// Reuse gallery, preview and copy rules, without exporting standalone chat skin or global selectors.
const shared = postcss.parse(await readFile(new URL('../../src/conversation/conversation.css', import.meta.url), 'utf8'));
shared.walkRules(rule => {
  const selectors = rule.selectors.filter(selector => /^(?:\.dc-(?:gallery|item|thumb|size|caption|preview|stage|copy|document)\b|:is\(\.dc-copy)/.test(selector));
  if (!selectors.length) rule.remove();
  else rule.selectors = selectors.map(selector => '.dcc-personal-workbench ' + selector);
});
shared.walkAtRules(at => { if (!at.nodes?.length || at.name === 'keyframes') at.remove(); });
const dialog = postcss.parse(await readFile(new URL('../../src/conversation/dialog.css', import.meta.url), 'utf8'));
dialog.walkRules(rule => {
  rule.selectors = rule.selectors.map(selector => '.dcc-personal-workbench ' + selector);
});
// The standalone package has no application entrypoint. Scope the shared
// transcript here as well so host CSS and other conversations stay untouched.
const transcript = postcss.parse(await readFile(new URL('../../src/conversation/transcript.css', import.meta.url), 'utf8'));
transcript.walkRules(rule => {
  rule.selectors = rule.selectors.map(selector => '.dcc-personal-workbench ' + selector);
});
await appendFile('dist/styles.css', [scoped, componentStyles, shared, panel, dialog, transcript].map(part => '\n' + part).join(''));

// The scoped stylesheet replaces the source-only CSS import in the published types.
const personaTypes = 'dist/src/conversation/Persona.d.ts';
const declaration = await readFile(personaTypes, 'utf8');
await writeFile(personaTypes, declaration.replace(/^import ['"]\.\/persona\.css['"];\r?\n/m, ''));
await writeFile('dist/styles.css.d.ts', 'export {};\n');

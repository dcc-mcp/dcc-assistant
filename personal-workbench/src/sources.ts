// Text identities only: no vendor SVGs, install probes, paths or connection settings.
const DCC_ECOSYSTEM_CATALOG: Array<{id:string;name:string;shortName?:string;aliases?:string[];adapter?:string;bridgeSkill?:string}> = [
  {"id":"maya","name":"Autodesk Maya","shortName":"Maya","aliases":["autodesk maya"],"adapter":"maya","bridgeSkill":"maya"},
  {"id":"3dsmax","name":"Autodesk 3ds Max","shortName":"3ds Max","aliases":["3ds max","3ds","max","autodesk 3ds max"],"adapter":"3dsmax","bridgeSkill":"3dsmax"},
  {"id":"blender","name":"Blender","shortName":"Blender","aliases":["blender foundation"],"adapter":"blender","bridgeSkill":"blender"},
  {"id":"c4d","name":"Cinema 4D","shortName":"Cinema 4D","aliases":["cinema4d","cinema 4d","cinema","maxon cinema 4d"],"adapter":"c4d","bridgeSkill":"c4d"},
  {"id":"zbrush","name":"Maxon ZBrush","shortName":"ZBrush","aliases":["zbrush-cua","maxon zbrush","pixologic zbrush"],"adapter":"zbrush","bridgeSkill":"zbrush"},
  {"id":"motionbuilder","name":"MotionBuilder","shortName":"MotionBuilder","aliases":["mobu","autodesk motionbuilder"],"adapter":"mobu","bridgeSkill":"mobu"},
  {"id":"modo","name":"Foundry Modo","shortName":"Modo","aliases":["foundry modo"]},
  {"id":"cascadeur","name":"Cascadeur","shortName":"Cascadeur","aliases":[]},
  {"id":"blockbench","name":"Blockbench","shortName":"Blockbench","aliases":[]},
  {"id":"sketchup","name":"SketchUp","shortName":"SketchUp","aliases":[]},
  {"id":"nomad","name":"Nomad Sculpt","shortName":"Nomad","aliases":["nomad sculpt"]},
  {"id":"marmoset","name":"Marmoset Toolbag","shortName":"Toolbag","aliases":["toolbag","marmoset toolbag"],"adapter":"marmoset","bridgeSkill":"marmoset"},
  {"id":"houdini","name":"SideFX Houdini","shortName":"Houdini","aliases":["sidefx houdini","houdinifx"],"adapter":"houdini","bridgeSkill":"houdini"},
  {"id":"marvelous","name":"Marvelous Designer","shortName":"Marvelous","aliases":["marvelous designer"]},
  {"id":"clo3d","name":"CLO 3D","shortName":"CLO 3D","aliases":["clo 3d"]},
  {"id":"speedtree","name":"SpeedTree","shortName":"SpeedTree","aliases":[]},
  {"id":"katana","name":"Foundry Katana","shortName":"Katana","aliases":["foundry katana"],"adapter":"katana","bridgeSkill":"katana"},
  {"id":"gaffer","name":"Gaffer","shortName":"Gaffer","aliases":[]},
  {"id":"clarisse","name":"Isotropix Clarisse","shortName":"Clarisse","aliases":["isotropix clarisse"]},
  {"id":"embergen","name":"JangaFX EmberGen","shortName":"EmberGen","aliases":["jangafx embergen"]},
  {"id":"liquigen","name":"JangaFX LiquiGen","shortName":"LiquiGen","aliases":["jangafx liquigen"]},
  {"id":"gaeaea","name":"QuadSpinner Gaea","shortName":"Gaea","aliases":["gaea","quadspinner gaea"]},
  {"id":"unreal","name":"Unreal Engine","shortName":"Unreal","aliases":["ue","ue5","unreal engine","unrealeditor"],"adapter":"unreal","bridgeSkill":"unreal"},
  {"id":"unity","name":"Unity Editor","shortName":"Unity","aliases":["unity editor"],"adapter":"unity","bridgeSkill":"unity"},
  {"id":"godot","name":"Godot Engine","shortName":"Godot","aliases":["godot engine"],"adapter":"godot","bridgeSkill":"godot"},
  {"id":"o3de","name":"Open 3D Engine","shortName":"O3DE","aliases":["open 3d engine"]},
  {"id":"omniverse","name":"NVIDIA Omniverse","shortName":"Omniverse","aliases":["nvidia omniverse"]},
  {"id":"touchdesigner","name":"TouchDesigner","shortName":"TouchDesigner","aliases":[],"adapter":"touchdesigner","bridgeSkill":"touchdesigner"},
  {"id":"wwise","name":"Audiokinetic Wwise","shortName":"Wwise","aliases":["audiokinetic wwise"]},
  {"id":"tiled","name":"Tiled Map Editor","shortName":"Tiled","aliases":["tiled map editor"]},
  {"id":"nuke","name":"Foundry Nuke","shortName":"Nuke","aliases":["foundry nuke","nukex"],"adapter":"nuke","bridgeSkill":"nuke"},
  {"id":"substance-painter","name":"Adobe Substance 3D Painter","shortName":"Substance Painter","aliases":["substance 3d painter","substance3d_painter","painter","substance"],"adapter":"substance","bridgeSkill":"substance"},
  {"id":"substance-designer","name":"Substance 3D Designer","shortName":"Substance Designer","aliases":["substance 3d designer","substance3d_designer"],"adapter":"substance-designer","bridgeSkill":"substance3d_designer"},
  {"id":"material-maker","name":"Material Maker","shortName":"Material Maker","aliases":["materialmaker"]},
  {"id":"mari","name":"Foundry Mari","shortName":"Mari","aliases":["foundry mari"]},
  {"id":"photoshop","name":"Adobe Photoshop","shortName":"Photoshop","aliases":["ps","adobe photoshop"],"adapter":"photoshop","bridgeSkill":"photoshop"},
  {"id":"after-effects","name":"Adobe After Effects","shortName":"After Effects","aliases":["ae","aftereffects","after effects","adobe after effects"],"adapter":"aftereffects","bridgeSkill":"aftereffects"},
  {"id":"premiere","name":"Adobe Premiere Pro","shortName":"Premiere Pro","aliases":["pr","premiere pro","adobe premiere"],"adapter":"premiere","bridgeSkill":"premiere"},
  {"id":"illustrator","name":"Adobe Illustrator","shortName":"Illustrator","aliases":["ai","adobe illustrator"],"adapter":"illustrator","bridgeSkill":"illustrator"},
  {"id":"davinci","name":"DaVinci Resolve","shortName":"DaVinci","aliases":["resolve","davinci resolve"]},
  {"id":"krita","name":"Krita","shortName":"Krita","aliases":[],"adapter":"krita","bridgeSkill":"krita"},
  {"id":"gimp","name":"GIMP","shortName":"GIMP","aliases":[],"adapter":"gimp","bridgeSkill":"gimp"},
  {"id":"comfyui","name":"ComfyUI","shortName":"ComfyUI","aliases":["comfy"],"adapter":"comfyui","bridgeSkill":"comfyui"},
  {"id":"shotgrid","name":"Flow Production Tracking","shortName":"ShotGrid","aliases":["fpt","flow production tracking"],"adapter":"fpt","bridgeSkill":"fpt"},
  {"id":"renderdoc","name":"RenderDoc","shortName":"RenderDoc","aliases":[]},
  {"id":"freecad","name":"FreeCAD","shortName":"FreeCAD","aliases":[],"adapter":"freecad","bridgeSkill":"freecad"},
  {"id":"openusd","name":"OpenUSD","shortName":"OpenUSD","aliases":["usd"],"adapter":"openusd","bridgeSkill":"openusd"},
  {"id":"rhino","name":"Rhino 3D","shortName":"Rhino 3D","aliases":["rhino 3d","rhinoceros"]},
];

interface MatchRule {
  id: string;
  exactTokens: Set<string>;
  substringTokens: string[];
}

const MATCH_RULES: MatchRule[] = DCC_ECOSYSTEM_CATALOG.map((entry) => {
  const exact = new Set<string>([entry.id.toLowerCase()]);
  const substrings: string[] = [];

  const register = (rawToken: string | undefined) => {
    const token = (rawToken ?? '').trim().toLowerCase();
    if (!token) return;
    exact.add(token);
    if (token.length >= 3) {
      substrings.push(token);
    }
  };

  register(entry.id);
  register(entry.adapter);
  register(entry.bridgeSkill);
  register(entry.name);
  register(entry.shortName);
  for (const alias of entry.aliases ?? []) {
    register(alias);
  }

  // Sort longest substring first so e.g. "substance 3d designer" matches before "substance".
  substrings.sort((a, b) => b.length - a.length);
  return { id: entry.id, exactTokens: exact, substringTokens: substrings };
});

// Pre-sort rules by longest substring token so more specific products (e.g. substance-designer)
// are evaluated ahead of broader aliases (e.g. substance-painter's "substance").
const SUBSTRING_SEARCH_PAIRS: Array<{ id: string; token: string }> = MATCH_RULES.flatMap((rule) =>
  rule.substringTokens.map((token) => ({ id: rule.id, token })),
).sort((a, b) => b.token.length - a.token.length);

const WORD_CHAR_RE = /[a-z0-9_]/;

function hasWholeTokenMatch(text: string, token: string): boolean {
  const startsWithWord = WORD_CHAR_RE.test(token[0]!);
  const endsWithWord = WORD_CHAR_RE.test(token[token.length - 1]!);
  let from = 0;
  while (from <= text.length - token.length) {
    const idx = text.indexOf(token, from);
    if (idx < 0) return false;
    const before = idx > 0 ? text[idx - 1]! : '';
    const afterIdx = idx + token.length;
    const after = afterIdx < text.length ? text[afterIdx]! : '';
    const beforeOk = !startsWithWord || !WORD_CHAR_RE.test(before);
    // A trailing version suffix ("3ds max 2024", "unreal 5.4") is a valid boundary,
    // but the version must itself end at a word boundary so "max2well" never matches.
    const versionMatch = /^\d+(?:\.\d+)*/.exec(text.slice(afterIdx));
    const versionOk = Boolean(versionMatch) && !WORD_CHAR_RE.test(text[afterIdx + versionMatch![0].length] ?? '');
    const afterOk = !endsWithWord || !WORD_CHAR_RE.test(after) || versionOk;
    if (beforeOk && afterOk) return true;
    from = idx + 1;
  }
  return false;
}

export function normalizeDccKey(raw: string | null | undefined): string {
  const s = String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/^@+/, '')
    .replace(/^dcc-target:/, '')
    .trim();
  if (!s) return 'dcc';

  // 1. Exact ID / alias / adapter match
  for (const rule of MATCH_RULES) {
    if (rule.exactTokens.has(s)) {
      return rule.id;
    }
  }

  // 2. Legacy version-suffixed IDs like "maya-2025", "blender-4.2", "unreal-5.4"
  const versionStripped = s.replace(/[-_\s]+\d+(?:\.\d+)*$/, '');
  if (versionStripped !== s) {
    for (const rule of MATCH_RULES) {
      if (rule.exactTokens.has(versionStripped)) {
        return rule.id;
      }
    }
  }

  // 3. Longest-token substring match with whole-token boundaries, so "unity" in "community"
  // or "max" in "maxwell" never matches, while "Autodesk 3ds Max 2024" still resolves.
  for (const { id, token } of SUBSTRING_SEARCH_PAIRS) {
    if (hasWholeTokenMatch(s, token)) {
      return id;
    }
  }

  return s;
}

export function formatSourceBadge(
  source?: string,
  currentSurface = 'desktop',
): { label: string; dccApp?: string } | null {
  if (!source) return null;
  const low = source.trim().toLowerCase();
  if (!low) return null;
  if (low === 'desktop') {
    return currentSurface !== 'desktop' ? { label: '桌面主控台同步' } : null;
  }
  if (low === 'feishu') return { label: '飞书同步' };
  if (low === 'dingtalk') return { label: '钉钉同步' };
  if (low === 'wecom') return { label: '企微同步' };
  if (low === 'schedule') return { label: '定时触发' };
  if (low === 'proactive') return { label: '主动巡检' };
  if (low === 'autonomy') return { label: '自主推进' };

  const dccKey = normalizeDccKey(low);
  const catalog = DCC_ECOSYSTEM_CATALOG.find((p) => p.id === dccKey);
  if (catalog) {
    const shortName = catalog.name.replace(/^(?:Autodesk|Adobe|SideFX|Foundry|Maxon)\s+/i, '');
    return {
      label: dccKey === normalizeDccKey(currentSurface) ? `${shortName} 当前面板` : `${shortName} 面板同步`,
      dccApp: dccKey,
    };
  }
  return { label: source };
}

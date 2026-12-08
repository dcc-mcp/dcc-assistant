import { useMemo } from 'react';
import { FileCode2, FileSpreadsheet, FileText, Layers } from 'lucide-react';

function inferDocBadgeMeta(nameOrExt: string): {
  badge: string;
  subtitle: string;
  accentBg: string;
  icon: 'doc' | 'sheet' | 'code' | '3d';
} {
  const low = nameOrExt.toLowerCase();
  if (/\.(csv|tsv|xlsx?)$/.test(low)) {
    return { badge: 'CSV', subtitle: 'SPREADSHEET', accentBg: '#15803d', icon: 'sheet' };
  }
  if (/\.json$/.test(low)) {
    return { badge: 'JSON', subtitle: 'DATA DOCUMENT', accentBg: '#0369a1', icon: 'sheet' };
  }
  if (/\.(docx?|rtf)$/.test(low)) {
    return { badge: 'DOCX', subtitle: 'DOCUMENT', accentBg: '#1d4ed8', icon: 'doc' };
  }
  if (/\.pdf$/.test(low)) {
    return { badge: 'PDF', subtitle: 'PDF DOCUMENT', accentBg: '#b91c1c', icon: 'doc' };
  }
  if (/\.(md|mdx|txt)$/.test(low)) {
    return { badge: 'MD', subtitle: 'MARKDOWN DOC', accentBg: '#2563eb', icon: 'doc' };
  }
  if (/\.(ma|mb|hip|hiplc|blend|fbx|obj|usd|usda|usdc)$/.test(low)) {
    const ext = low.split('.').pop()?.toUpperCase() || '3D';
    return { badge: ext, subtitle: 'DCC 3D ASSET', accentBg: '#0f766e', icon: '3d' };
  }
  const ext = low.split('.').pop()?.toUpperCase() || 'FILE';
  return { badge: ext.slice(0, 4), subtitle: 'SOURCE CODE', accentBg: '#374151', icon: 'code' };
}

export function DocumentPreviewCard({
  name,
  previewText,
  sizeBytes,
  compact = false,
}: {
  name: string;
  previewText?: string;
  sizeBytes?: number;
  compact?: boolean;
}) {
  const meta = inferDocBadgeMeta(name);
  const IconComp =
    meta.icon === 'sheet'
      ? FileSpreadsheet
      : meta.icon === 'code'
        ? FileCode2
        : meta.icon === '3d'
          ? Layers
          : FileText;

  const cleanHeading = useMemo(() => {
    if (previewText) {
      const h = previewText
        .split(/\r?\n/)
        .find((l) => l.trim().startsWith('#'))
        ?.replace(/^#+\s*/, '')
        .trim();
      if (h) return h;
    }
    return name.replace(/\.[^.]+$/, '');
  }, [name, previewText]);

  const previewLines = useMemo(() => {
    if (!previewText) return [];
    return previewText
      .split(/\r?\n/)
      .map((l) => l.replace(/^[#>*`|-]+\s*/, '').trim())
      .filter((l) => l.length > 2)
      .slice(0, 4);
  }, [previewText]);

  if (compact || (meta.icon === 'sheet' && !previewText)) {
    return (
      <div
        className="my-1 inline-flex max-w-[300px] items-center gap-2.5 rounded-[11px] border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-3 py-2 text-left"
      >
        <span
          style={{ backgroundColor: meta.accentBg }}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-[7px] text-white"
        >
          <IconComp size={14} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold text-[var(--dcc-text)]">
            {name}
          </span>
          <span className="block font-mono-tabular text-[10px] text-[var(--dcc-muted)]">
            {meta.badge}
            {sizeBytes ? ` · ${(sizeBytes / 1024).toFixed(1)} KB` : ''}
          </span>
        </span>
      </div>
    );
  }

  return (
    <div
        className="group/doc my-2 flex w-[264px] max-w-full flex-col overflow-hidden rounded-[14px] border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] text-left"
    >
      {/* Miniature Paper / Document Thumbnail Window (Matches 图三) */}
      <div className="flex h-[116px] w-full flex-col justify-between overflow-hidden border-b border-[var(--dcc-divider)] bg-[var(--dcc-canvas)] p-3">
        <div className="space-y-1.5">
          <div className="truncate text-[12px] font-bold tracking-[-0.01em] text-[var(--dcc-text)]">
            {cleanHeading}
          </div>
          {previewLines.length > 0 ? (
            <div className="space-y-1">
              {previewLines.map((ln, idx) => (
                <div
                  key={idx}
                  className="truncate text-[9.5px] leading-[1.35] text-[var(--dcc-muted)]"
                >
                  {ln}
                </div>
              ))}
            </div>
          ) : (
            /* Clean schematic document wireframe bars when content hasn't been preloaded yet */
            <div className="space-y-1.5 pt-1">
              <div className="grid grid-cols-3 gap-1 rounded border border-[var(--dcc-divider)] p-1">
                <span className="h-2 rounded-sm bg-[var(--dcc-active)]" />
                <span className="col-span-2 h-2 rounded-sm bg-[var(--dcc-hover)]" />
                <span className="h-2 rounded-sm bg-[var(--dcc-hover)]" />
                <span className="col-span-2 h-2 rounded-sm bg-[var(--dcc-hover)]" />
              </div>
              <div className="h-1.5 w-5/6 rounded-full bg-[var(--dcc-hover)]" />
              <div className="h-1.5 w-3/5 rounded-full bg-[var(--dcc-hover)]" />
            </div>
          )}
        </div>
      </div>

      {/* Crisp Footer Row (`Icon + Title + DOCX/MARKDOWN Subtitle`) */}
      <div className="flex w-full items-center gap-2.5 px-3 py-2.5">
        <span
          style={{ backgroundColor: meta.accentBg }}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] text-white"
        >
          <IconComp size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] font-semibold text-[var(--dcc-text)]">
            {name.replace(/\.[^.]+$/, '')}
          </div>
          <div className="font-mono-tabular text-[10px] tracking-wide text-[var(--dcc-muted)]">
            {meta.badge}
            {sizeBytes ? ` · ${(sizeBytes / 1024).toFixed(1)} KB` : ` · ${meta.subtitle}`}
          </div>
        </div>
      </div>
    </div>
  );
}

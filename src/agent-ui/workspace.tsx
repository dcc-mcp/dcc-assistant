"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Group, Panel, Separator, SeparatorOverlay, type Layout } from "react-resizable-panels";

export type AgentWorkspacePanel = "history" | "conversation" | "preview";
export type AgentWorkspacePreset = "desktop" | "dcc";

export interface AgentWorkspaceLayout {
  compactBelow: number;
  historyPercent: number;
  previewPercent: number;
}

const presets: Record<AgentWorkspacePreset, AgentWorkspaceLayout> = {
  desktop: { compactBelow: 760, historyPercent: 22, previewPercent: 27 },
  dcc: { compactBelow: 920, historyPercent: 23, previewPercent: 28 },
};

export interface AgentWorkspaceProps {
  history?: ReactNode;
  toolbar?: ReactNode;
  notices?: ReactNode;
  children: ReactNode;
  preview?: ReactNode;
  previewVisible?: boolean;
  className?: string;
  labels?: Partial<Record<AgentWorkspacePanel, string>>;
  resizeLabels?: Partial<Record<"history" | "preview", string>>;
  selectedPanel?: AgentWorkspacePanel;
  onPanelChange?: (panel: AgentWorkspacePanel) => void;
  preset?: AgentWorkspacePreset;
  layout?: Partial<AgentWorkspaceLayout>;
  layoutKey?: string;
}

function loadLayout(key: string | undefined, panelIds: string[]): Layout | undefined {
  if (!key) return;
  try {
    const sizes: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
    if (Array.isArray(sizes) && sizes.length === panelIds.length &&
      sizes.every((size) => typeof size === "number" && size > 0 && size <= 100) &&
      Math.abs(sizes.reduce((total, size) => total + size, 0) - 100) < 0.01) {
      return Object.fromEntries(panelIds.map((id, index) => [id, sizes[index]]));
    }
  } catch { /* Storage may be unavailable in an embedded surface. */ }
}

export function AgentWorkspace({
  history, toolbar, notices, children, preview, previewVisible = true, className, labels, resizeLabels,
  selectedPanel, onPanelChange, preset = "desktop", layout, layoutKey,
}: AgentWorkspaceProps) {
  const [active, setActive] = useState<AgentWorkspacePanel>("conversation");
  const [compact, setCompact] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const { compactBelow, historyPercent, previewPercent } = { ...presets[preset], ...layout };
  const hasHistory = Boolean(history);
  const hasPreview = Boolean(preview) && previewVisible;
  const selected = selectedPanel ?? active;
  const panel = (selected === "preview" && !hasPreview) || (selected === "history" && !hasHistory)
    ? "conversation" : selected;
  const buttons: [AgentWorkspacePanel, string][] = [];
  if (hasHistory) buttons.push(["history", labels?.history ?? "History"]);
  buttons.push(["conversation", labels?.conversation ?? "Chat"]);
  if (hasPreview) buttons.push(["preview", labels?.preview ?? "Preview"]);

  const panelIds = useMemo(() => [
    ...(hasHistory ? [`${id}-history`] : []),
    `${id}-conversation`,
    ...(hasPreview ? [`${id}-preview`] : []),
  ], [id, hasHistory, hasPreview]);
  const storageKey = layoutKey
    ? `auroraview:agent-layout:v1:${layoutKey}:${Number(hasHistory)}${Number(hasPreview)}`
    : undefined;
  const savedLayout = useMemo(() => loadLayout(storageKey, panelIds), [storageKey, panelIds]);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const resize = (width: number) => {
      element.dataset.narrow = String(width <= 480);
      setCompact(width < compactBelow);
    };
    resize(element.clientWidth);
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [compactBelow]);

  return <div ref={root} className={`av-agent-workspace ${className ?? ""}`} data-compact={compact}>
    <header className="av-workspace-toolbar">
    {compact && buttons.length > 1 && <nav className="av-agent-navigation" aria-label="工作区面板">
      {buttons.map(([key, label]) => <button type="button" key={key}
        aria-controls={`${id}-${key}`} aria-pressed={panel === key}
        onClick={() => { setActive(key); onPanelChange?.(key); }}>{label}</button>)}
    </nav>}
    {toolbar}
    </header>
    {notices}
    <Group className="av-agent-panels" orientation="horizontal" disabled={compact} resizePreviewMode="separator"
      defaultLayout={savedLayout}
      onLayoutChanged={(sizes, { isUserInteraction }) => {
        if (!storageKey || !isUserInteraction) return;
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(panelIds.map((id) => sizes[id])));
        } catch { /* Resizing remains available without persistence. */ }
      }}>
      <SeparatorOverlay className="av-agent-resize-guide" />
      {hasHistory && <Panel key="history" id={`${id}-history`} className="av-agent-history"
        data-pane="history" data-active={panel === "history"} defaultSize={`${historyPercent}%`}
        minSize={compact ? 0 : 160} maxSize={compact ? "100%" : "40%"} style={{ overflow: "hidden" }}>{history}</Panel>}
      {hasHistory && <Separator key="history-separator" className="av-agent-separator"
        aria-label={resizeLabels?.history ?? "Resize history pane"} />}
      <Panel key="conversation" id={`${id}-conversation`} className="av-agent-conversation"
        data-pane="conversation" data-active={panel === "conversation"}
        minSize={compact ? 0 : 320} style={{ overflow: "hidden" }}>{children}</Panel>
      {hasPreview && <Separator key="preview-separator" className="av-agent-separator"
        aria-label={resizeLabels?.preview ?? "Resize preview pane"} />}
      {hasPreview && <Panel key="preview" id={`${id}-preview`} className="av-agent-preview"
        data-pane="preview" data-active={panel === "preview"} defaultSize={`${previewPercent}%`}
        minSize={compact ? 0 : 200} maxSize={compact ? "100%" : "45%"} style={{ overflow: "hidden" }}>{preview}</Panel>}
    </Group>
  </div>;
}

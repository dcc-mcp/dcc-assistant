"use client";

import { useLayoutEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { observeQtScale } from '../qt-display.js';
import { ArrowLeft, PanelLeft } from 'lucide-react';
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

/** Only breakpoints enter React state. Pixel changes stay on the workspace. */
export function workspaceLayout(width: number, height: number, compactBelow: number) {
  return {
    compact: width < compactBelow,
    slim: width < 270,
    depth: height < 224 ? 'flat' : height < 340 ? 'short' : 'normal',
  } as const;
}

export function visiblePanes(compact: boolean, selected: AgentWorkspacePanel) {
  return { conversation: !compact || selected === 'conversation', history: !compact || selected === 'history' };
}

type WorkspaceSlot = ReactNode | ((layout: ReturnType<typeof workspaceLayout>) => ReactNode);

export interface AgentWorkspaceProps {
  history?: WorkspaceSlot;
  toolbar?: WorkspaceSlot;
  compactConversation?: boolean;
  notices?: ReactNode;
  children: WorkspaceSlot;
  preview?: ReactNode;
  previewVisible?: boolean;
  className?: string;
  surfaceProps?: { style?: CSSProperties; [key: `data-${string}`]: string | undefined };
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
  history, toolbar, compactConversation = false, notices, children, preview, previewVisible = true, className, surfaceProps, labels, resizeLabels,
  selectedPanel, onPanelChange, preset = "desktop", layout, layoutKey,
}: AgentWorkspaceProps) {
  const [active, setActive] = useState<AgentWorkspacePanel>("conversation");
  const [room, setRoom] = useState<ReturnType<typeof workspaceLayout>>({
    compact: preset === 'dcc', slim: false, depth: 'normal',
  });
  const {compact} = room;
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const { compactBelow, historyPercent, previewPercent } = { ...presets[preset], ...layout };
  const hasHistory = Boolean(history);
  const hasPreview = Boolean(preview) && previewVisible;
  const selected = selectedPanel ?? active;
  const panel = (selected === "preview" && !hasPreview) || (selected === "history" && !hasHistory)
    ? "conversation" : selected;
  const switchTo = (key: AgentWorkspacePanel) => { setActive(key); onPanelChange?.(key); };
  const alternate = panel === 'history' ? 'conversation' : 'history';
  const alternateLabel = alternate === 'history' ? labels?.history ?? 'History' : labels?.conversation ?? 'Chat';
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
    const measure = () => {
      const {clientWidth: width, clientHeight: height} = element;
      if (!width || !height) return;
      // clientWidth and clientHeight are already in local layout units.
      const next = workspaceLayout(width, height, compactBelow);
      element.style.setProperty('--dc-workspace-height', height + 'px');
      setRoom(prev => prev.compact === next.compact && prev.slim === next.slim && prev.depth === next.depth ? prev : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    const stopScale = observeQtScale(element, measure);
    return () => { stopScale(); observer.disconnect(); };
  }, [compactBelow]);

  return <div {...surfaceProps} ref={root} className={`av-agent-workspace ${className ?? ""}`} data-compact={compact}
    data-slim={room.slim} data-depth={room.depth} data-notice={!!notices}>
    <header className="av-workspace-toolbar">
    {compact && compactConversation && hasHistory && !hasPreview ? (
      <button type="button" className="dc-header-control dc-history-toggle" aria-label={alternateLabel}
        title={alternateLabel} aria-controls={id + '-' + alternate} onClick={() => switchTo(alternate)}>
        {alternate === 'history' ? <PanelLeft aria-hidden size={17} /> : <ArrowLeft aria-hidden size={18} />}
      </button>
    ) : compact && buttons.length > 1 && <nav className="av-agent-navigation" aria-label="工作区面板">
      {buttons.map(([key, label]) => <button type="button" key={key}
        aria-controls={`${id}-${key}`} aria-pressed={panel === key}
        onClick={() => switchTo(key)}>{label}</button>)}
    </nav>}
    {typeof toolbar === 'function' ? toolbar(room) : toolbar}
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
        minSize={compact ? 0 : 160} maxSize={compact ? "100%" : "40%"} style={{ overflow: "hidden" }}>
          {typeof history === 'function' ? history(room) : history}
        </Panel>}
      {hasHistory && <Separator key="history-separator" className="av-agent-separator"
        aria-label={resizeLabels?.history ?? "Resize history pane"} />}
      <Panel key="conversation" id={`${id}-conversation`} className="av-agent-conversation"
        data-pane="conversation" data-active={panel === "conversation"}
        minSize={compact ? 0 : 320} style={{ overflow: "hidden" }}>
          {typeof children === 'function' ? children(room) : children}
        </Panel>
      {hasPreview && <Separator key="preview-separator" className="av-agent-separator"
        aria-label={resizeLabels?.preview ?? "Resize preview pane"} />}
      {hasPreview && <Panel key="preview" id={`${id}-preview`} className="av-agent-preview"
        data-pane="preview" data-active={panel === "preview"} defaultSize={`${previewPercent}%`}
        minSize={compact ? 0 : 200} maxSize={compact ? "100%" : "45%"} style={{ overflow: "hidden" }}>{preview}</Panel>}
    </Group>
  </div>;
}

"use client";

import { useCallback } from "react";
import {
  AgentWorkspace as UpstreamAgentWorkspace,
  visiblePanes,
  workspaceLayout,
  type AgentWorkspaceLayout,
  type AgentWorkspacePanel,
  type AgentWorkspacePreset,
  type AgentWorkspaceProps,
  type AgentWorkspaceRoom,
  type AgentWorkspaceSlot,
} from "@auroraview/agent-ui";
import { observeQtScale } from "../qt-display.js";

export {
  visiblePanes,
  workspaceLayout,
  type AgentWorkspaceLayout,
  type AgentWorkspacePanel,
  type AgentWorkspacePreset,
  type AgentWorkspaceProps,
  type AgentWorkspaceRoom,
  type AgentWorkspaceSlot,
};

/** Thin host wrapper binding Qt high-DPI scale observation to @auroraview/agent-ui's AgentWorkspace. */
export function AgentWorkspace(props: AgentWorkspaceProps) {
  const observeScale = useCallback((element: HTMLElement, onMeasure: () => void) => {
    const sync = () => {
      if (element.clientHeight > 0) {
        element.style.setProperty("--dc-workspace-height", `${element.clientHeight}px`);
      }
      onMeasure();
    };
    sync();
    return observeQtScale(element, sync);
  }, []);

  return <UpstreamAgentWorkspace {...props} observeScale={props.observeScale ?? observeScale} />;
}

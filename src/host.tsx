import './embedded-web-compat.js';
import { createRoot } from 'react-dom/client';
import { Assistant } from './Assistant.js';
import { DesktopWorkbench } from './DesktopWorkbench.js';
import { assistantMounts } from './mount.js';
export type { HostIntent, HostMountOptions, HostTransport, HostTransport as AssistantHostTransport } from './native-client.js';
export type { HostProgress } from './reply-stream.js';
export type { RunInputBody, RunInputRequest } from './run-input.js';
export type AssistantSurface = import('./native-client.js').HostMountOptions['surface'];
export type { ComposerCapabilities, ComposerSkill, TurnAttachment, TurnContext } from './composer.js';
export type { HandoffInstance, HandoffTarget, IncomingHandoff, HandoffReceipt } from './handoff.js';
export { hostTheme, hostPolicy, hostSubmitMode, nativeHostStyle, hostFields, hostComposerKey } from './conversation/HostTheme.js';
export type { HostAppearance, HostColor, HostField, HostKey, HostPolicy, HostSpecialty, HostTheme } from './conversation/HostTheme.js';
export type { PublishedImage } from './conversation/images.js';
export type { AssistantProfile, RunPhase, RunOutcome } from './brand/portrait.js';
export type { AssistantClient, ViewState, Agent, Session, Message } from './client.js';
export type { PublicDetail, HostNotice, ConversationMode } from './presentation.js';
export {
  AgentNumberScrubber,
  AgentVectorInput,
  AgentSceneOutliner,
  AgentSlideOutlineCard,
  AgentDocumentPatchCard,
} from '@auroraview/agent-ui/dcc-primitives';
export type {
  AgentNumberScrubberProps,
  AgentVectorInputProps,
  AgentSceneNode,
  AgentSceneOutlinerProps,
  AgentSlideOutlineItem,
  AgentSlideOutlineCardProps,
  AgentDocumentPatchCardProps,
} from '@auroraview/agent-ui/dcc-primitives';
export {
  WorkItemsWorkspace,
  WorkItemDetailDrawer,
} from '@auroraview/agent-ui/work-tracker';
export {
  AgentDeliverableLibrary,
  AgentThreadIssuePill,
  AgentThreadOutputsPopover,
} from '@auroraview/agent-ui/deliverables';
export {
  AgentSubagentSessionPane,
  AgentSubagentHeaderControl,
} from '@auroraview/agent-ui/subagents';
export {
  AgentDccDiscoveryPanel,
  AgentOnboardingWizard,
  AgentWhatsNewModal,
  AgentCoachPopover,
  AgentOnboardingChecklist,
  AgentStudioDeployPanel,
  AgentInstallerProgressShell,
} from '@auroraview/agent-ui/onboarding';
export {
  AgentFederatedThreadHub,
  AgentInstanceGroupList,
  AgentEnginePicker,
  AgentCommandPalette,
  AgentStatusFooterBar,
} from '@auroraview/agent-ui/thread-hub';
export {
  AgentCollapsibleSection,
  AgentCornerBadge,
  AgentIconButton,
  AgentStatusDot,
} from '@auroraview/agent-ui/collapsible';
export type {
  AgentBadgeTone,
  AgentCollapsibleSectionProps,
  AgentCornerBadgeProps,
  AgentCornerPosition,
  AgentIconButtonProps,
  AgentStatusDotProps,
} from '@auroraview/agent-ui/collapsible';
export {
  AgentDecodedImageCache,
  AgentFeedViewCache,
  AgentProgressiveFeed,
  distributeMasonryColumns,
} from '@auroraview/agent-ui/feed';
export type {
  AgentFeedLayout,
  AgentProgressiveFeedLabels,
  AgentProgressiveFeedProps,
} from '@auroraview/agent-ui/feed';
export {
  AgentActionLinkChip,
  AgentActionLinkMenu,
  AgentCommandConfirmDialog,
  AgentLinkGlyph,
  DEFAULT_AGENT_LINK_REGISTRY,
  buildAppRouteUri,
  buildCommandLinkUri,
  createAgentLinkRegistry,
  safeAgentLinkUrlTransform,
} from '@auroraview/agent-ui/link-protocol';
export type {
  AgentActionLinkChipProps,
  AgentActionLinkMenuProps,
  AgentCommandConfirmDialogProps,
  AgentLinkContextAction,
  AgentLinkHostCapabilities,
  AgentLinkProtocolRegistry,
  ParsedAgentActionLink,
} from '@auroraview/agent-ui/link-protocol';
export {
  AgentTeachingCoachOverlay,
  AgentTeachingIsland,
  AgentTeachingSpotlight,
  useTeachingCoach,
} from '@auroraview/agent-ui/teaching-coach';
export type {
  AgentTeachingCoachLabels,
  AgentTeachingCoachOverlayProps,
  AgentTeachingCorrection,
  AgentTeachingFlow,
  AgentTeachingIslandProps,
  AgentTeachingMode,
  AgentTeachingPlacement,
  AgentTeachingRect,
  AgentTeachingSpotlightProps,
  AgentTeachingStatus,
  AgentTeachingStep,
  AgentTeachingSurface,
} from '@auroraview/agent-ui/teaching-coach';
export {
  AgentDiagramBlock,
  layoutFlowchartDiagram,
  parseMermaidDiagram,
} from '@auroraview/agent-ui/diagrams';
export type {
  AgentDiagramBlockProps,
  ParsedAgentDiagram,
} from '@auroraview/agent-ui/diagrams';
export {
  AgentProjectSessionTree,
  AgentWorkerEmblem,
  buildProjectSessionTree,
} from '@auroraview/agent-ui/session-tree';
export type {
  AgentProjectGroup,
  AgentProjectSessionItem,
  AgentProjectSessionTreeProps,
  AgentSessionTreeNode,
} from '@auroraview/agent-ui/session-tree';
export {
  AgentFileArtifactCard,
  AgentSessionInspectorPanel,
  AgentTurnScrubberRail,
  AgentTurnTraceBar,
  detectFileArtifactKind,
} from '@auroraview/agent-ui/message-rich';
export type {
  AgentFileArtifactCardProps,
  AgentSessionInspectorPanelProps,
  AgentTurnScrubberItem,
  AgentTurnTraceBarProps,
  AgentTurnTraceStep,
} from '@auroraview/agent-ui/message-rich';
export { buildStrictRoutingDirectives } from './routing-directives.js';
export type {
  DccMentionTarget,
  ThreadMentionRef,
  StrictRoutingInput,
  StrictRoutingResult,
} from './routing-directives.js';
export {
  VIEWPORT_MIN_ZOOM,
  VIEWPORT_MAX_ZOOM,
  clampViewportZoom,
  toNormalizedViewportCoords,
  applyThemeInstant,
} from './viewport-input.js';
export type { DccRemoteInputEvent, ViewportRectLike } from './viewport-input.js';
export const { mountAssistant, mountHostAssistant } = assistantMounts((container, client, native, linked) => {
  const root = createRoot(container);
  root.render(native && client ? <DesktopWorkbench client={client} linked={linked} /> : <Assistant client={client} />);
  return () => root.unmount();
});

export type { DictationCapability, DictationIntent, DictationResult, DictationTransport } from './dictation.js';

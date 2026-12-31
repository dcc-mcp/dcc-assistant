import { publishedImages, type PublishedImage } from '../../src/conversation/images.js';
import { historyIdentity, projectTranscript, publicReply, transcriptText } from '../../src/presentation.js';
import type { TranscriptBlock } from '../../src/conversation/transcript-types.js';

/** Presentation only. The host passes already-authorized content, never raw runtime traces or handles. */
export type ChatSkinId = 'codex-minimal' | 'antigravity-studio' | 'graphite-dcc' | 'warm-editorial' | 'compact-td';
export type ReasoningDisplayMode = 'minimal' | 'steps_only' | 'expanded';
export interface ExecutionStep {
  id: string;
  status: 'running' | 'done' | 'failed';
  text: string;
  durationMs?: string;
  file?: {name: string};
}
export interface PersonalTurn {
  blocks?: readonly TranscriptBlock[];
  id: string;
  /** Optional authoritative binding for a live turn, independent of the presentation ID. */
  runKey?: string;
  attempt?: number;
  userText?: string;
  userImages?: readonly PublishedImage[];
  replyImages?: readonly PublishedImage[];
  replyMarkdown: string;
  source?: string;
  quotedText?: string;
  timestamp?: string;
  dccRefs?: readonly string[];
  skillChips?: readonly string[];
  referenceLabels?: readonly string[];
  documents?: readonly {id: string; name: string; previewText?: string; sizeBytes?: number}[];
  /** Optional public, user-visible progress summaries; not private model reasoning. */
  thoughtText?: string;
  thoughtDurationSec?: string;
  steps?: readonly ExecutionStep[];
  streaming?: boolean;
  errorText?: string;
}

/** Structural subset of the shared web client's normalized message. Extra fields aren't forwarded. */
export interface PersonalHistoryMessage {
  run_id?: string;
  attempt?: number;
  blocks?: readonly TranscriptBlock[];
  id: string;
  role: string;
  content: string;
  images?: readonly PublishedImage[];
  context?: { app?: string; attrs?: Record<string, unknown> };
}

function strings(x: unknown): string[] | undefined {
  return Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : undefined;
}

/** Project one session's ordered, append-only history. Never merge equal prompts by text.
 * Prefer the original persisted run identity. Without one, pair only adjacent user → assistant messages.
 * For richer/parallel live data, provide the host's grouped PersonalTurn[] snapshot directly instead.
 */
function legacyBlocks(text: string, images?: readonly PublishedImage[]): TranscriptBlock[] {
  const blocks: TranscriptBlock[] = [];
  if (text) blocks.push({kind:'text', text});
  if (images?.length) blocks.push({kind:'images', images});
  return blocks;
}

export function toPersonalTurns(messages: readonly PersonalHistoryMessage[], sessionId?: string): PersonalTurn[] {
  const turns: PersonalTurn[] = [];
  const byRun = new Map<string, PersonalTurn>();
  let adjacent: PersonalTurn | undefined;
  const seen = new Set<string>();
  for (const msg of messages) {
    if (msg.role !== 'assistant' && msg.role !== 'user') { adjacent = undefined; continue; }
    if (seen.has(msg.id)) continue;
    seen.add(msg.id);
    const attrs = msg.context?.attrs;
    const identity = historyIdentity(msg);
    const key = identity?.key || /^msg_(run_[A-Za-z0-9_-]+)_(?:user|assistant)$/.exec(msg.id)?.[1];
    const run = key && JSON.stringify([key, identity?.attempt]);
    const blocks = msg.role === 'assistant' ? projectTranscript(msg.blocks, sessionId, identity, false) : undefined;
    const images = blocks ? [] : publishedImages(msg.images);
    if (msg.role === 'assistant') {
      const reply = blocks ? transcriptText(blocks) : publicReply(msg.content);
      const target = run ? byRun.get(run) : adjacent;
      if (target) {
        if (blocks || target.blocks) {
          target.blocks = projectTranscript([
            ...(target.blocks ?? legacyBlocks(target.replyMarkdown, target.replyImages)),
            ...(blocks ?? legacyBlocks(reply, images)),
          ]);
          delete target.replyImages;
        } else if (images.length) {
          target.replyImages = publishedImages([...(target.replyImages ?? []), ...images]);
        }
        if (reply) target.replyMarkdown += (target.replyMarkdown ? '\n\n' : '') + reply;
      } else {
        const own: PersonalTurn = {id: msg.id, replyMarkdown: reply};
        if (blocks) own.blocks = blocks;
        if (images.length) own.replyImages = images;
        turns.push(own);
        if (run) byRun.set(run, own);
      }
      adjacent = undefined;
      continue;
    }
    const turn: PersonalTurn = {
      id: msg.id, userText: msg.content, replyMarkdown: '', source: msg.context?.app,
      dccRefs: strings(attrs?.dcc_refs), skillChips: strings(attrs?.skill_chips),
      quotedText: typeof attrs?.quoted_text === 'string' ? attrs.quoted_text : undefined,
    };
    if (images.length) turn.userImages = images;
    turns.push(turn);
    if (run) byRun.set(run, turn);
    adjacent = run ? undefined : turn;
  }
  return turns;
}

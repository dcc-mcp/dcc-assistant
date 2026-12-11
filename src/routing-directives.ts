/**
 * Transport-neutral strict routing directive builder for DCC AI assistants.
 *
 * Ensures explicit `@DCC`, `@Thread`, and `$Skill` mentions are passed as
 * unambiguous system-level routing directives so models never silently fall back
 * to an unrelated online DCC host when the explicitly mentioned DCC is offline.
 */

export interface DccMentionTarget {
  dccApp: string;
  displayName: string;
  online: boolean;
  instanceId?: string;
}

export interface ThreadMentionRef {
  sessionId: string;
  title?: string;
  excerpt?: string;
}

export interface StrictRoutingInput {
  dccTargets?: readonly DccMentionTarget[];
  threadRefs?: readonly ThreadMentionRef[];
  skillIds?: readonly string[];
}

export interface StrictRoutingResult {
  directives: string[];
  primaryDccTarget: DccMentionTarget | null;
  allOffline: boolean;
}

export function buildStrictRoutingDirectives(input: StrictRoutingInput): StrictRoutingResult {
  const directives: string[] = [];
  const dccTargets = input.dccTargets ?? [];
  const threadRefs = input.threadRefs ?? [];
  const skillIds = input.skillIds ?? [];

  const primaryDccTarget = dccTargets[0] ?? null;
  const allOffline = dccTargets.length > 0 && dccTargets.every((t) => !t.online);

  if (dccTargets.length > 0) {
    const summary = dccTargets
      .map(
        (t) =>
          `${t.displayName} (app=${t.dccApp}, status=${t.online ? 'ONLINE' : 'OFFLINE'}${t.instanceId ? `, instance=${t.instanceId}` : ''})`,
      )
      .join('; ');
    const offlineWarning = allOffline
      ? ' The explicitly mentioned target is OFFLINE; do NOT silently substitute or inspect another online DCC application. Inform the user that the requested DCC is offline and offer to launch or connect it.'
      : '';
    directives.push(`[STRICT DCC TARGET ROUTING] Target(s): ${summary}.${offlineWarning}`);
  }

  if (threadRefs.length > 0) {
    const refs = threadRefs
      .map((r) => `${r.title || r.sessionId} (session_id=${r.sessionId})`)
      .join('; ');
    directives.push(
      `[STRICT THREAD REFERENCE ROUTING] Prioritize context from referenced thread(s): ${refs}.`,
    );
  }

  if (skillIds.length > 0) {
    const list = skillIds.map((id) => `$${id.replace(/^\$+/, '')}`).join(', ');
    directives.push(
      `[STRICT SKILL ROUTING] User explicitly invoked skill(s): ${list}. Load and apply these skills for this turn.`,
    );
  }

  return {
    directives,
    primaryDccTarget,
    allOffline,
  };
}

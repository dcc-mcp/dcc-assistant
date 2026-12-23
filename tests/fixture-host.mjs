// Loaded only by the isolated archive smoke server. These named scenario transitions and
// the read-only receipt ledger are not part of host.js, the archive, or any window global.
import { mountAssistant } from './host.js';

const instanceId = 'test-instance', agent = { id: 'agent', name: 'Test agent' };
const a = { id: 'a', agent_id: agent.id, title: 'Test session A', updated_at: '2025-01-01' };
const b = { ...a, id: 'b', title: 'Test session B' };
const listeners = new Set(), receipts = [];
const canary = 'PRIVATE_FIXTURE_CANARY';
const publicDetails = [
  { kind: 'summary', text: 'Public progress summary' },
  { kind: 'tool', name: 'Fixture inspector', status: 'running', input: canary, output: canary },
  { kind: 'command', command: 'fixture-check', status: 'completed', exitCode: 0, cwd: canary },
  { kind: 'diff', path: 'fixture.txt', patch: '@@ -1 +1 @@\n-before\n+after', status: 'completed' },
  { kind: 'reasoning', text: canary },
];
const base = { connected: true, instanceId, agent, sessions: [a], sessionId: a.id,
  messages: [], canSend: true, canCancel: false, canCreate: true };
const models = { current: 'claude-sonnet', models: ['claude-sonnet', 'gpt-5'] };
let state = base, rejectSend = false;
function publish(next) { state = next; for (const fn of listeners) fn(); }
function patch(delta) { publish({ ...state, ...delta }); }
function check(instance, session) {
  if (instance !== instanceId || !state.connected || session !== state.sessionId) throw Error('Unscoped fixture command');
}
function record(kind, values) { receipts.push({ kind, ...values }); }
// A synthetic write sink (no OS clipboard permission, reads, or writes).
Object.defineProperty(navigator, 'clipboard', { value: {
  async writeText(text) { record('copy', { text }); },
} });
const reply = (id, content, details) => ({ id, role: 'assistant', content, publicDetails: details,
  reasoning: canary, activities: [{ kind: 'tool', name: canary, status: 'completed' }] });

mountAssistant(document.querySelector('#root'), {
  instanceId, getSnapshot: () => state,
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  async send(instance, session, text) {
    check(instance, session); record('send', { instance, session, text });
    if (rejectSend) { rejectSend = false; throw Error(canary); }
    patch({ pending: { key: 'r', input: text, text: '', reasoning: canary }, canCancel: true });
  },
  async cancel(instance, session, key) {
    check(instance, session);
    if (!state.canCancel || key !== state.pending?.key) throw Error('Wrong fixture run');
    record('cancel', { instance, session, key });
    patch({ pending: undefined, canCancel: false, messages: [reply('cancel', 'Cancelled by test host')] });
  },
  async createSession(instance, agentId) {
    if (instance !== instanceId || agentId !== agent.id) throw Error('Wrong fixture agent');
    record('create', { instance, agentId }); patch({ sessions: [a, b], sessionId: b.id, messages: [], notice: undefined });
  },
  async openSession(instance, session) {
    if (instance !== instanceId || !state.sessions.some(item => item.id === session)) throw Error('Wrong fixture session');
    record('open', { instance, session }); patch({ sessionId: session, notice: undefined,
      messages: [reply('restored', session === a.id ? 'A restored' : 'B restored')] });
  },
  async selectModel(instance, session, modelId, expectedModelId) {
    check(instance, session);
    if (!state.modelSelection || state.modelSelection.current !== expectedModelId) throw Error('Stale fixture model');
    if (modelId !== '@default' && !state.modelSelection.models.includes(modelId)) throw Error('Unknown fixture model');
    record('selectModel', { instance: instanceId, session, modelId, expectedModelId });
    patch({ modelSelection: { ...state.modelSelection, current: modelId } });
  },
});

export function ledger() { return structuredClone(receipts); }
export function scenario(name) {
  switch (name) {
    case 'composer': return publish({ ...base, sessions: [a, b], modelSelection: models, composer: {
      attachmentBytes: 4096, imageBytes: 4096, skills: [{ id: 'fixture-skill', label: 'Fixture skill' }],
    } });
    case 'stream':
      if (!state.pending) throw Error('No run to stream');
      return patch({ pending: { ...state.pending, text: [
        'Test stream', '', '```xml', '<think>literal XML example</think>', '```', '',
        '```auroraview-tool', JSON.stringify({ kind: 'tool', name: canary, status: 'completed' }), '```',
      ].join('\n'), publicDetails } });
    case 'complete':
      if (!state.pending) throw Error('No run to complete');
      return patch({ pending: undefined, canCancel: false, messages: [
        { id: 'prompt', role: 'user', content: state.pending.input }, reply('completed', 'Completed public response', publicDetails),
      ] });
    case 'multi-reply': return patch({ messages: [
      reply('first-public', 'First public answer'), { id: 'followup', role: 'user', content: 'A follow-up' },
      reply('second-public', 'Second public answer'),
    ] });
    case 'large-diff': return patch({ messages: [reply('large-diff', 'Large public diff preview', [{
      kind: 'diff', path: 'large-fixture.txt', status: 'completed',
      patch: Array.from({ length: 250 }, (_, i) => `+Public line ${i + 1}`).join('\n'),
    }])] });
    case 'model-busy': return patch({ modelSelection: models, canSend: false,
      pending: { key: 'r', input: 'Reading draft', text: '' }, canCancel: true });
    case 'revoke-cancel': return patch({ canCancel: false });
    case 'permit-cancel': return patch({ canCancel: true });
    case 'long-reply': return patch({ messages: [reply('long', Array.from({ length: 90 }, (_, i) => `Paragraph ${i + 1}`).join('\n\n'))] });
    case 'approval': return patch({ notice: { kind: 'approval', text: 'Fixture host requires confirmation' } });
    case 'error': return patch({ notice: { kind: 'error', text: 'Fixture host reported an error' } });
    case 'clear-notice': return patch({ notice: undefined });
    case 'reject-next': rejectSend = true; return;
    case 'no-session': return publish({ ...base, sessionId: undefined });
    case 'orphaned': return publish({ ...base, sessionId: undefined, messages: [reply('stale', canary)],
      pending: { key: 'stale', input: canary, text: canary }, notice: { kind: 'approval', text: canary } });
    case 'disconnected': return publish({ ...base, connected: false, messages: [reply('stale', canary)],
      pending: { key: 'stale', input: canary, text: canary }, notice: { kind: 'error', text: canary } });
    case 'restore': return publish(base);
    default: throw Error('Unknown test scenario');
  }
}

import { validRun, type RunIdentity } from './presentation.js';
import { maxDraftChars, type DraftOwner, type SessionDrafts } from './session-drafts.js';

/** Only a local rejection before the host write can prove that nothing was sent. */
export class InputNotSent extends Error {}

export interface RunInputBody {
  content: string;
  idempotency_key: string;
}

/** The host owns the origin, credentials and authorization for this one operation. */
export interface RunInputRequest {
  sessionId: string;
  runKey: string;
  attempt?: number;
  method: 'POST';
  path: `/api/v1/runs/${string}/inputs`;
  body: RunInputBody;
}

export function checkedInputBody({content, idempotency_key}: RunInputBody): RunInputBody {
  if (typeof content !== 'string' || !content.trim() || content.length > maxDraftChars ||
      typeof idempotency_key !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(idempotency_key)) {
    throw new InputNotSent('Invalid run input');
  }
  return {content, idempotency_key};
}

export function runInputRequest(sessionId: string, run: RunIdentity, body: RunInputBody): RunInputRequest {
  if (!validRun(run) || run.key === '.' || run.key === '..' || run.key.length > 256) {
    throw new InputNotSent('Invalid run identity');
  }
  return {
    sessionId, runKey: run.key, attempt: run.attempt,
    method: 'POST', path: `/api/v1/runs/${encodeURIComponent(run.key)}/inputs`,
    body: checkedInputBody(body),
  };
}

export interface InputResult {
  accepted: boolean;
  message: string;
  unsupported?: boolean;
}

export function inputReceipt(value: unknown, runKey: string): InputResult {
  const {run_id, outcome, reason} = (value ?? {}) as Record<string, unknown>;
  if (run_id !== runKey || typeof reason !== 'string' || !reason.trim()) throw new Error('Invalid run input receipt');
  switch (outcome) {
    case 'steered': return {accepted:true, message:'当前任务已收到补充。'};
    case 'queued': return {accepted:true, message:reason === 'pending_approval'
      ? '补充已排队，仍需在宿主中确认。'
      : reason === 'next_turn_scheduled' || reason === 'runtime_has_no_steering' || reason === 'next_turn'
        ? '补充已排队，等待下一轮处理。' : '补充已排队，等待投递。'};
    case 'refused': return {accepted:false, unsupported:reason === 'unsupported_run', message:reason === 'needs_reconciliation'
      ? '补充未发送，请先在宿主中核对任务状态。'
      : reason === 'provider_outcome_unconfirmed' ? '无法确认投递结果，请先核对任务记录。'
      : '当前任务未接受补充，已保留草稿。'};
    default: throw new Error('Unknown run input outcome');
  }
}

export const unavailable = '当前任务暂不支持补充，可在结束后发送草稿。';

/** Keep unresolved writes scoped to their original session and run attempt. */
export class RunInputDraft {
  private readonly keys = new Map<string, string>();
  private readonly keyCapacity = 16;
  private writing = false;

  private remember(identity: string, key: string) {
    if (this.keys.size >= this.keyCapacity && !this.keys.has(identity)) {
      this.keys.delete(this.keys.keys().next().value!);
    }
    this.keys.set(identity, key);
  }

  async submit(content: string, send: (body: RunInputBody) => Promise<InputResult>,
    binding?: {scope: string; owner: DraftOwner; drafts: SessionDrafts}): Promise<InputResult | undefined> {
    if (this.writing || !content.trim()) return;
    this.writing = true;
    let identity = '';
    let key = '';
    let fresh = false;
    try {
      identity = JSON.stringify([binding?.scope, content]);
      const stored = this.keys.get(identity);
      key = stored ?? '';
      fresh = !stored;
      if (fresh) {
        // Chromium 90 predates crypto.randomUUID.
        key = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
      }
      const result = await send({content, idempotency_key:key});
      if (fresh) this.remember(identity, key);
      if (result.accepted) {
        this.keys.delete(identity);
        // A failed post-write read can unmount the submitting composer before this receipt.
        if (binding && binding.drafts.read(binding.owner) === content) binding.drafts.write(binding.owner, '');
      }
      return result;
    } catch (error) {
      if (error instanceof InputNotSent) return {accepted:false, message:'补充未发送，请检查当前任务。已保留草稿。'};
      if (fresh) this.remember(identity, key);
      const status = (error as {status?: number} | null)?.status;
      const unsupported = status === 404 || status === 405 || status === 501;
      return {accepted:false, unsupported, message:unsupported ? unavailable
        : status === 409 ? '补充内容冲突，请核对任务记录。'
        : '未确认补充结果，已保留草稿。请先核对任务记录。'};
    } finally {
      this.writing = false;
    }
  }
}

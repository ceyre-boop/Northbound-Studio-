/* lib/ai.ts — the one place this site asks an AI.
 *
 * Every model call the site makes goes through ask(). It runs on Northbound's Anthropic API key (the monthly
 * credits), never the Max plan, and the key never leaves this file: it is read from the environment, sent only to
 * api.anthropic.com, and is not logged, returned or put in a prompt.
 *
 * Why raw fetch and not the Anthropic SDK: this site has no install step (vercel.json `installCommand`), the same
 * reason lib/mail.ts and the Stripe routes call REST directly. One POST does not justify adding the first
 * dependency a function would need installed.
 *
 * Caps, because the endpoints that call this are public:
 *   - input is clipped before it is sent, and output is capped with max_tokens, per task;
 *   - each task has a ceiling on calls per instance per day (lib/guard.ts counters), so a script can't run up a bill;
 *   - one attempt, a hard timeout, no retries here (the caller decides what a failure means to the visitor).
 * The counters are per warm instance, like every limit in lib/guard.ts; the Anthropic account's own monthly spend
 * limit is the ceiling that holds across instances.
 *
 * Env: NB_ANTHROPIC_API_KEY. Without it every call answers { ok: false, reason: 'not-set-up' } and the caller
 * degrades honestly.
 */
import { overLimit } from './guard.js';

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';
/** Fast and cheap on purpose: a visitor is waiting on every one of these calls. */
export const MODEL = 'claude-haiku-5-5';

const DAY = 24 * 60 * 60_000;

export type Task = 'gift-profile' | 'gift-chat';

/** Per task: characters of input kept, tokens of output allowed, calls per instance per day, seconds to wait. */
const BUDGET: Record<Task, { inChars: number; outTokens: number; perDay: number; timeoutMs: number }> = {
  'gift-profile': { inChars: 24_000, outTokens: 1500, perDay: 300, timeoutMs: 30_000 },
  'gift-chat': { inChars: 12_000, outTokens: 400, perDay: 4000, timeoutMs: 20_000 },
};

export type Turn = { role: 'user' | 'assistant'; content: string };
export type AiReason = 'not-set-up' | 'over-budget' | 'refused' | 'cut-off' | 'unavailable';
export type AiAnswer =
  | { ok: true; text: string; inputTokens: number; outputTokens: number }
  | { ok: false; reason: AiReason; detail: string };

export interface AiRequest {
  task: Task;
  system: string;
  messages: Turn[];
  /** A JSON Schema: the answer comes back as one JSON document that matches it. */
  schema?: Record<string, unknown>;
}

export const aiReady = (): boolean => !!process.env.NB_ANTHROPIC_API_KEY;

/** Keep the newest turns that fit: the oldest go first, the last (the visitor's question) always stays. */
function clip(messages: Turn[], max: number): Turn[] {
  const kept: Turn[] = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    const room = max - used;
    if (room <= 0) break;
    const content = m.content.length > room ? m.content.slice(0, room) : m.content;
    kept.unshift({ role: m.role, content });
    used += content.length;
  }
  while (kept.length && kept[0].role !== 'user') kept.shift(); // the API wants a user turn first
  return kept;
}

export async function ask(req: AiRequest): Promise<AiAnswer> {
  const key = process.env.NB_ANTHROPIC_API_KEY;
  if (!key) return { ok: false, reason: 'not-set-up', detail: 'NB_ANTHROPIC_API_KEY is not set' };
  const b = BUDGET[req.task];
  if (overLimit(`ai:${req.task}`, 'all', b.perDay, DAY)) {
    return { ok: false, reason: 'over-budget', detail: `the daily ceiling for ${req.task} was reached on this instance` };
  }
  const messages = clip(req.messages, b.inChars);
  if (!messages.length) return { ok: false, reason: 'unavailable', detail: 'nothing to send' };

  const body: Record<string, unknown> = {
    model: MODEL,
    max_tokens: b.outTokens,
    system: req.system,
    messages,
    // No visible reasoning is needed for a short reply, and a visitor is waiting.
    thinking: { type: 'disabled' },
    output_config: {
      effort: 'low',
      ...(req.schema ? { format: { type: 'json_schema', schema: req.schema } } : {}),
    },
  };

  let res: Response;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': API_VERSION },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(b.timeoutMs),
      redirect: 'error', // the key must never follow a redirect to another address
    });
  } catch (err) {
    return { ok: false, reason: 'unavailable', detail: err instanceof Error ? err.name : 'network error' };
  }
  const data = (await res.json().catch(() => ({}))) as {
    content?: { type: string; text?: string }[];
    stop_reason?: string;
    usage?: { input_tokens?: number; output_tokens?: number };
    error?: { type?: string; message?: string };
  };
  if (!res.ok) {
    // The API's own message can quote the request; keep only its type and a short, key-free line for the log.
    return { ok: false, reason: 'unavailable', detail: `${res.status} ${data.error?.type ?? ''} ${(data.error?.message ?? '').slice(0, 160)}`.trim() };
  }
  if (data.stop_reason === 'refusal') return { ok: false, reason: 'refused', detail: 'the model declined' };
  const text = (data.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('').trim();
  if (!text) return { ok: false, reason: 'unavailable', detail: `empty answer (${data.stop_reason ?? 'no stop reason'})` };
  if (data.stop_reason === 'max_tokens' && req.schema) return { ok: false, reason: 'cut-off', detail: 'the answer was cut off before the JSON closed' };
  const inputTokens = data.usage?.input_tokens ?? 0, outputTokens = data.usage?.output_tokens ?? 0;
  console.log('[ai]', { task: req.task, inputTokens, outputTokens }); // numbers only, never text
  return { ok: true, text, inputTokens, outputTokens };
}

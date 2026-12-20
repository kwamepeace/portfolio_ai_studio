/**
 * One place the app asks a model anything.
 *
 * Two providers sit behind generateContent: the OpenAI-compatible one in
 * fallback.ts and Gemini. The OpenAI-compatible one answers first whenever it
 * is configured — Gemini's free tier refuses valid requests with a 400 often
 * enough that it is better kept as the backup. AI_PRIMARY=gemini reverses that.
 *
 * The Gemini half also handles model names moving: a name that works on one key
 * 404s on another, and Google retires them on its own schedule. Rather than
 * hardcode one and break, this asks the key which models it can actually use,
 * picks the best available, and caches that. A 404 mid-flight invalidates the
 * cache and retries once.
 */

import { callFallback, fallbackConfigured } from "@/lib/ai/fallback";

const API_ROOT = "https://generativelanguage.googleapis.com/v1beta";

/** Never auto-select these — wrong modality or not general text models. */
const EXCLUDE = /embedding|aqa|image|imagen|tts|audio|live|veo|vision/i;

const cache = new Map<Tier, { model: string; at: number }>();
const CACHE_MS = 60 * 60 * 1000;   // an hour is plenty; warm instances reuse it

export class GeminiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "GeminiError";
  }
}

interface ModelInfo { name?: string; supportedGenerationMethods?: string[] }

/**
 * "fast" favours flash: cheap, quick, fine for short tool-driven turns. This is
 * the volume tier — the chat assistant fires several calls per question.
 *
 * "deep" favours a stronger model for the analysis surfaces, which run rarely.
 * On the free tier the pro models carry much tighter per-minute limits, so
 * GEMINI_DEEP_MODEL lets you pin something cheaper without touching the code;
 * unset, "deep" now prefers the strongest *flash* rather than reaching for pro,
 * because a rate-limited answer is worth less than a slightly weaker one.
 */
export type Tier = "fast" | "deep";

/** Every model this key can call generateContent on, best candidate first. */
export async function listUsableModels(apiKey: string, tier: Tier = "fast"): Promise<string[]> {
  const res = await fetch(`${API_ROOT}/models?pageSize=200`, {
    headers: { "x-goog-api-key": apiKey },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new GeminiError(`Could not list models (${res.status}).`, res.status);
  }

  const json: { models?: ModelInfo[] } = await res.json();
  const usable = (json.models ?? [])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => (m.name ?? "").replace(/^models\//, ""))
    .filter((name) => name && !EXCLUDE.test(name));

  return usable.sort((a, b) => rank(a, tier) - rank(b, tier));
}

/**
 * Lower is better. Ranked from what the key reports rather than a hardcoded
 * list, so new model generations are picked up without a code change.
 *
 * "-latest" aliases win: they track whatever Google currently serves, so they
 * cannot go stale the way a pinned version does. Note the listing is not a
 * promise — a name can appear here and still 404 on call (gemini-2.5-flash
 * does exactly that on some keys), which is why generateContent re-resolves.
 */
function rank(name: string, tier: Tier = "fast"): number {
  const preview = /preview|exp(?:erimental)?|thinking/i.test(name);
  const flash = /flash/i.test(name);
  const pro = /pro/i.test(name);
  const lite = /lite/i.test(name);
  const alias = /-latest$/.test(name);
  const version = Number.parseFloat(/gemini-(\d+(?:\.\d+)?)/.exec(name)?.[1] ?? "0");

  let score = 0;
  if (preview) score += 1000;          // stable names first, always
  // Both tiers stay on flash; "deep" just prefers the biggest flash available
  // and refuses lite. Pro is a last resort — its free-tier RPM is tiny.
  if (!flash) score += pro ? 200 : 400;
  if (lite) score += tier === "deep" ? 400 : 15;
  if (alias) score -= 10;               // an alias beats any pinned version
  return score - version;               // otherwise newer generation wins
}

/** The model to use: the configured one if set, else the best the key offers. */
export async function resolveModel(apiKey: string, tier: Tier = "fast"): Promise<string> {
  const pinned = tier === "deep" ? process.env.GEMINI_DEEP_MODEL?.trim() : undefined;
  const configured = pinned || process.env.GEMINI_MODEL?.trim();
  if (configured) return configured;

  const hit = cache.get(tier);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.model;

  const models = await listUsableModels(apiKey, tier);
  if (models.length === 0) {
    throw new GeminiError("This API key cannot access any text generation models.", 502);
  }

  cache.set(tier, { model: models[0], at: Date.now() });
  return models[0];
}

export interface GenerateOptions {
  systemInstruction?: string;
  contents: unknown;
  tools?: unknown;
  toolConfig?: unknown;
  generationConfig?: Record<string, unknown>;
  timeoutMs?: number;
  /** "deep" picks a pro model. Use where being right matters more than speed. */
  tier?: Tier;
  /**
   * Epoch ms by which an answer must exist, across every retry and both
   * providers. Defaults to BUDGET_MS from the call. Without one, retries and
   * the hand-off stacked past the serverless time limit and the request was
   * killed — the "timed out" the assistant kept showing.
   */
  deadline?: number;
}

interface GenerateResult {
  model: string;
  /** Set when a second provider answered instead of Gemini. */
  provider?: string;
  candidate: {
    content?: { role?: string; parts?: ({ text?: string } & Record<string, unknown>)[] };
    finishReason?: string;
  } | undefined;
  promptFeedback?: { blockReason?: string };
}

const TRANSIENT = new Set([500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;

/** Total time for one generateContent call. Kept under the routes' maxDuration (60 s). */
const BUDGET_MS = 45_000;
const PER_CALL_MS = 25_000;

export const timeLeft = (deadline: number) => deadline - Date.now();

/** A single provider call's timeout: its own cap, but never past the deadline. */
export const callTimeout = (deadline: number, cap = PER_CALL_MS) => Math.max(1000, Math.min(cap, timeLeft(deadline)));

const isTimeout = (err: unknown) =>
  err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError" || /timed? ?out|aborted/i.test(err.message));

const TOO_SLOW = "The AI took too long to answer. Try again in a moment, or ask something narrower.";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Quick turns skip most of the model's "thinking". Flash models reason before
 * every reply by default, which is where most of the assistant's wait went;
 * a tool-driven chat turn doesn't need it. Gemini 3 takes thinkingLevel, 2.5
 * and the -latest aliases take thinkingBudget. A model that rejects either is
 * remembered and asked without it from then on. The "deep" tier keeps its
 * default reasoning: those reviews run rarely and being right matters more.
 */
const thinkingRejected = new Set<string>();

function withThinking(config: Record<string, unknown> | undefined, model: string, tier: Tier): Record<string, unknown> | undefined {
  if (tier !== "fast" || thinkingRejected.has(model) || !/flash/i.test(model)) return config;
  const thinkingConfig = /gemini-3/i.test(model) ? { thinkingLevel: "low" } : { thinkingBudget: 0 };
  return { ...(config ?? {}), thinkingConfig };
}

/** True when at least one provider can answer. */
export function aiConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY || fallbackConfigured();
}

/**
 * Which provider goes first. Gemini leads; the OpenAI-compatible provider, when
 * configured, stays as a silent backup for the moments Gemini's free tier
 * rate-limits or rejects a request. Set AI_PRIMARY=fallback to put the other
 * provider in front instead. Remove AI_FALLBACK_* to run on Gemini alone.
 */
function geminiFirst(): boolean {
  if (!process.env.GEMINI_API_KEY) return false;
  return process.env.AI_PRIMARY?.trim().toLowerCase() !== "fallback";
}

/** Errors Gemini can raise that the other provider may well answer instead. */
const HANDOFF = new Set([400, 429, 500, 502, 503, 504]);

/**
 * Ask a provider, with the other one standing by. Whichever leads, a refusal
 * that the second provider might not share is handed across rather than
 * surfaced — the caller only ever sees an answer or a real failure.
 */
export async function generateContent(input: GenerateOptions): Promise<GenerateResult> {
  const opts: GenerateOptions = { ...input, deadline: input.deadline ?? Date.now() + BUDGET_MS };
  const deadline = opts.deadline!;
  if (!geminiFirst()) {
    try {
      // The leader gets most of the budget, never all of it: the backup must
      // still have time to answer if the leader stalls.
      const alt = await callFallback({ ...opts, timeoutMs: callTimeout(deadline, Math.min(PER_CALL_MS, timeLeft(deadline) * 0.6)) });
      return { model: alt.model, provider: alt.provider, candidate: alt.candidate };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      if (!process.env.GEMINI_API_KEY) {
        throw new GeminiError(`The AI provider failed: ${detail}`, 502);
      }
      console.warn(`Primary provider failed (${detail}); trying Gemini.`);
      if (timeLeft(deadline) < 3000) throw new GeminiError(TOO_SLOW, 504);
    }
    // Gemini is the backup here, so it must not hand back to a provider that
    // has already refused this request.
    return callGemini(opts, false);
  }

  return callGemini(opts, fallbackConfigured());
}

/**
 * Call generateContent, healing what can be healed:
 *   404 — wrong model name for this key: re-resolve and retry once.
 *   503 — model overloaded upstream (common on the free tier): back off and
 *         retry. This is transient and usually clears within a second or two.
 *   400/429 — bad request or rate limit: retrying changes nothing, so hand the
 *         request to the other provider if it has not already had a turn.
 */
async function callGemini(opts: GenerateOptions, canHandOff: boolean): Promise<GenerateResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GeminiError("GEMINI_API_KEY is not set.", 503);

  const tier = opts.tier ?? "fast";
  let model = await resolveModel(apiKey, tier);
  let reResolved = false;
  const contents = withThoughtSignatures(opts.contents);

  const deadline = opts.deadline ?? Date.now() + BUDGET_MS;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (timeLeft(deadline) < 2000) throw new GeminiError(TOO_SLOW, 504);
    let res: Response;
    try {
    res = await fetch(
      `${API_ROOT}/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          ...(opts.systemInstruction
            ? { systemInstruction: { parts: [{ text: opts.systemInstruction }] } }
            : {}),
          contents,
          ...(opts.tools ? { tools: opts.tools } : {}),
          ...(opts.toolConfig ? { toolConfig: opts.toolConfig } : {}),
          ...(withThinking(opts.generationConfig, model, tier) ? { generationConfig: withThinking(opts.generationConfig, model, tier) } : {}),
        }),
        signal: AbortSignal.timeout(callTimeout(deadline, opts.timeoutMs ?? PER_CALL_MS)),
      }
    );
    } catch (err) {
      if (!isTimeout(err)) throw err;
      // Gemini stalled. Let the other provider try with what time is left.
      if (canHandOff && fallbackConfigured() && timeLeft(deadline) > 4000) {
        const alt = await callFallback({ ...opts, timeoutMs: callTimeout(deadline) });
        return { model: alt.model, provider: alt.provider, candidate: alt.candidate };
      }
      throw new GeminiError(TOO_SLOW, 504);
    }

    if (res.ok) {
      const json = await res.json();
      return { model, candidate: json?.candidates?.[0], promptFeedback: json?.promptFeedback };
    }

    const detail = await res.text().catch(() => "");
    console.error("Gemini request failed:", res.status, model, detail.slice(0, 400));

    // A model that doesn't take the thinking setting: drop it for good and retry.
    if (res.status === 400 && /thinking/i.test(detail) && !thinkingRejected.has(model)) {
      thinkingRejected.add(model);
      continue;
    }

    // Wrong name for this key — find one that isn't, then retry.
    if (res.status === 404 && !reResolved) {
      reResolved = true;
      cache.delete(tier);
      const candidates = await listUsableModels(apiKey, tier).catch(() => [] as string[]);
      const next = candidates.find((m) => m !== model);
      if (next) {
        console.warn(`Model "${model}" unavailable; falling back to "${next}".`);
        cache.set(tier, { model: next, at: Date.now() });
        model = next;
        continue;
      }
      throw new GeminiError(
        process.env.GEMINI_MODEL
          ? `Model "${model}" is not available to this API key. Unset GEMINI_MODEL to ` +
            `auto-select, or check /api/ai/models for the list.`
          : "This API key cannot access any text generation model.",
        502
      );
    }

    // Overloaded upstream — wait and try again before giving up.
    if (TRANSIENT.has(res.status) && attempt < MAX_ATTEMPTS - 1 && timeLeft(deadline) > 700 * (attempt + 1) + 5000) {
      await sleep(700 * (attempt + 1));
      continue;
    }

    // Rate limited, rejected outright, or overloaded past the point of retrying:
    // hand the request to the other provider if it has not already tried.
    if (HANDOFF.has(res.status) && canHandOff && fallbackConfigured() && timeLeft(deadline) > 4000) {
      try {
        const alt = await callFallback({ ...opts, timeoutMs: callTimeout(deadline) });
        console.warn(`Gemini ${res.status}; answered by ${alt.provider} (${alt.model}).`);
        return { model: alt.model, provider: alt.provider, candidate: alt.candidate };
      } catch (err) {
        console.error("Fallback provider failed:", err instanceof Error ? err.message : err);
      }
    }

    if (res.status === 429) {
      throw new GeminiError("Rate limit reached on the free tier. Try again in a minute.", 429);
    }
    if (TRANSIENT.has(res.status)) {
      throw new GeminiError(
        "The model is overloaded right now. Give it a few seconds and try again.",
        503
      );
    }
    if (res.status === 400) {
      throw new GeminiError(
        `Gemini rejected the request (400): ${detail.slice(0, 200) || "no detail given"}`,
        502
      );
    }
    throw new GeminiError(`Gemini returned ${res.status}.`, 502);
  }

  throw new GeminiError("The model is overloaded right now. Try again shortly.", 503);
}

/**
 * Gemini's thinking models require every functionCall part in the history to
 * carry the thoughtSignature they issued. Calls produced by the other provider
 * (or saved before signatures were kept) have none, and Gemini then rejects the
 * whole request with a 400. Google documents a placeholder signature for
 * exactly this case — history that did not come from Gemini — so stamp it on
 * any call that lacks a real one. Real signatures are left untouched.
 */
const PLACEHOLDER_SIGNATURE = "skip_thought_signature_validator";

function withThoughtSignatures(contents: unknown): unknown {
  if (!Array.isArray(contents)) return contents;
  return contents.map((turn: { role?: string; parts?: Record<string, unknown>[] }) => {
    if (turn?.role !== "model" || !Array.isArray(turn.parts)) return turn;
    let first = true;
    return {
      ...turn,
      parts: turn.parts.map((part) => {
        if (!part?.functionCall) return part;
        // Only the first call of a parallel batch carries a signature.
        const needs = first && !part.thoughtSignature && !part.thought_signature;
        first = false;
        return needs ? { ...part, thoughtSignature: PLACEHOLDER_SIGNATURE } : part;
      }),
    };
  });
}

/** Text of the first candidate part, or null. */
export function textOf(result: GenerateResult): string | null {
  const text = result.candidate?.content?.parts?.[0]?.text;
  return typeof text === "string" && text.trim() ? text : null;
}

/** Parse a JSON-mode response, or null if it wasn't valid JSON. */
export function jsonOf<T>(result: GenerateResult): T | null {
  const text = textOf(result);
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/**
 * The OpenAI-compatible provider — the one the app asks first.
 *
 * Any OpenAI-compatible endpoint works — Groq, Cerebras, OpenRouter, a local
 * server — configured entirely by environment:
 *
 *   AI_FALLBACK_BASE_URL   e.g. https://api.groq.com/openai/v1
 *   AI_FALLBACK_API_KEY
 *   AI_FALLBACK_MODEL      e.g. llama-3.3-70b-versatile
 *
 * Set these and this provider handles every call, with Gemini behind it. The
 * names still say "fallback" because that is what it started as; AI_PRIMARY in
 * gemini.ts is what decides the order now.
 *
 * Requests and responses are translated at the boundary and handed back in
 * Gemini's shape, so nothing upstream — routes, the client tool loop — needs to
 * know which provider actually answered.
 */

interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response?: unknown };
}
interface GeminiContent { role?: string; parts?: GeminiPart[] }

interface OpenAiMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
  name?: string;
}

export function fallbackConfigured(): boolean {
  return !!(process.env.AI_FALLBACK_BASE_URL && process.env.AI_FALLBACK_API_KEY);
}

let modelCache: { id: string; at: number } | null = null;
const MODEL_TTL = 60 * 60 * 1000;

/**
 * Never pick these. Providers list speech, embedding and safety-classifier
 * models alongside chat ones, and some carry licence terms that must be
 * accepted in a console before they will answer at all.
 */
const NOT_CHAT =
  /whisper|tts|speech|audio|orpheus|canopylabs|playai|embed|guard|safety|moderation|rerank|ocr|vision-only|distil/i;

/**
 * Ask the provider what it serves. Model names are retired constantly — a
 * pinned one works until the day it does not — so the live list is the
 * authority rather than anything written here.
 */
export async function listFallbackModels(): Promise<string[]> {
  const baseUrl = process.env.AI_FALLBACK_BASE_URL!.replace(/\/+$/, "");
  const res = await fetch(`${baseUrl}/models`, {
    headers: { Authorization: `Bearer ${process.env.AI_FALLBACK_API_KEY}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`could not list models (${res.status})`);

  const json = await res.json();
  const ids: string[] = (json?.data ?? [])
    .map((m: { id?: string }) => m.id)
    .filter((id: string) => id && !NOT_CHAT.test(id));

  return ids.sort((a, b) => rankModel(a) - rankModel(b));
}

/** Lower is better. Bigger instruct-tuned chat models first; previews last. */
function rankModel(id: string): number {
  let score = 0;
  if (/preview|experimental|-exp\b/i.test(id)) score += 100;
  if (/instruct|chat|versatile/i.test(id)) score -= 20;

  // Parameter count is the best proxy for capability that survives across
  // providers, since naming conventions do not.
  const params = /(\d+(?:\.\d+)?)\s*b\b/i.exec(id);
  if (params) score -= Math.min(Number(params[1]), 200) / 4;

  if (/\b(mini|small|tiny|lite)\b|-(mini|small|tiny|lite)\b/i.test(id)) score += 15;
  return score;
}

/** The model to use: the pinned one, else the best the provider offers. */
export async function resolveFallbackModel(): Promise<string> {
  const pinned = process.env.AI_FALLBACK_MODEL?.trim();
  if (pinned) return pinned;

  if (modelCache && Date.now() - modelCache.at < MODEL_TTL) return modelCache.id;

  const models = await listFallbackModels();
  if (models.length === 0) throw new Error("provider lists no usable chat models");
  modelCache = { id: models[0], at: Date.now() };
  return models[0];
}

/**
 * Gemini keeps tool calls and their results in `parts`; OpenAI keeps them in
 * separate messages joined by an id. Gemini has no ids, so they are synthesised
 * positionally — the two sides always appear in order, so an index is enough.
 */
function toOpenAiMessages(contents: GeminiContent[], system?: string): OpenAiMessage[] {
  const messages: OpenAiMessage[] = [];
  if (system) messages.push({ role: "system", content: system });

  let callSeq = 0;
  const pendingIds: string[] = [];

  for (const turn of contents) {
    const parts = turn.parts ?? [];
    const text = parts.map((p) => p.text).filter(Boolean).join("\n").trim();
    const calls = parts.map((p) => p.functionCall).filter(Boolean);
    const responses = parts.map((p) => p.functionResponse).filter(Boolean);

    if (responses.length > 0) {
      for (const r of responses) {
        const id = pendingIds.shift() ?? `call_${callSeq++}`;
        messages.push({
          role: "tool",
          tool_call_id: id,
          name: r!.name,
          content: JSON.stringify(r!.response ?? {}),
        });
      }
      continue;
    }

    if (calls.length > 0) {
      const tool_calls = calls.map((c) => {
        const id = `call_${callSeq++}`;
        pendingIds.push(id);
        return {
          id, type: "function" as const,
          function: { name: c!.name, arguments: JSON.stringify(c!.args ?? {}) },
        };
      });
      messages.push({ role: "assistant", content: text || null, tool_calls });
      continue;
    }

    if (!text) continue;
    messages.push({ role: turn.role === "model" ? "assistant" : "user", content: text });
  }

  return messages;
}

interface ToolDecl { name: string; description: string; parameters: unknown }

export interface FallbackRequest {
  systemInstruction?: string;
  contents: unknown;
  /** Gemini's tool block, narrowed at use rather than at the boundary. */
  tools?: unknown;
  generationConfig?: Record<string, unknown>;
  timeoutMs?: number;
  /** Epoch ms after which no further attempt is started (see GenerateOptions.deadline). */
  deadline?: number;
}

export interface FallbackResult {
  model: string;
  provider: string;
  candidate: {
    content?: { role?: string; parts?: ({ text?: string } & Record<string, unknown>)[] };
    finishReason?: string;
  } | undefined;
}

export async function callFallback(opts: FallbackRequest): Promise<FallbackResult> {
  const baseUrl = process.env.AI_FALLBACK_BASE_URL!.replace(/\/+$/, "");
  const apiKey = process.env.AI_FALLBACK_API_KEY!;
  let model = await resolveFallbackModel();

  const contents = (Array.isArray(opts.contents) ? opts.contents : []) as GeminiContent[];
  const wantsJson = opts.generationConfig?.responseMimeType === "application/json";
  const schema = opts.generationConfig?.responseSchema;

  // Gemini enforces a response schema natively; OpenAI-compatible servers vary
  // in whether they do, so the shape is also stated in the prompt. Belt and
  // braces beats a malformed payload the caller has to reject.
  let system = opts.systemInstruction;
  if (wantsJson && schema) {
    system = `${system ?? ""}\n\nReply with JSON only — no prose, no code fences — ` +
      `matching this schema exactly:\n${JSON.stringify(schema)}`;
  }

  const toolBlock = Array.isArray(opts.tools)
    ? (opts.tools[0] as { functionDeclarations?: ToolDecl[] } | undefined)
    : undefined;
  const declarations = toolBlock?.functionDeclarations ?? [];
  const body: Record<string, unknown> = {
    model,
    messages: toOpenAiMessages(contents, system),
    temperature: opts.generationConfig?.temperature ?? 0.3,
    ...(wantsJson ? { response_format: { type: "json_object" } } : {}),
    ...(declarations.length
      ? {
          tools: declarations.map((d) => ({
            type: "function",
            function: { name: d.name, description: d.description, parameters: d.parameters },
          })),
          tool_choice: "auto",
        }
      : {}),
  };

  const send = async (m: string) =>
    fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ ...body, model: m }),
      signal: AbortSignal.timeout(Math.max(1000, Math.min(opts.timeoutMs ?? 25000, (opts.deadline ?? Infinity) - Date.now()))),
    });

  let res = await send(model);

  /*
   * A model can be unusable for more than one reason: the name was retired
   * (404), or it carries licence terms nobody has accepted (400). Both are
   * recoverable by trying the next-best model, so walk the ranked list rather
   * than giving up on the first refusal — and remember the one that worked.
   */
  if (res.status === 404 || res.status === 400) {
    const firstDetail = await res.text().catch(() => "");
    modelCache = null;
    const candidates = (await listFallbackModels().catch(() => [] as string[]))
      .filter((m) => m !== model)
      .slice(0, 4);

    for (const candidate of candidates) {
      // Walking the list costs a round trip each; stop when the time is gone.
      if (opts.deadline && opts.deadline - Date.now() < 3000) break;
      const attempt = await send(candidate);
      if (attempt.ok) {
        console.warn(`Fallback model "${model}" unusable; using "${candidate}".`);
        modelCache = { id: candidate, at: Date.now() };
        model = candidate;
        res = attempt;
        break;
      }
      await attempt.text().catch(() => "");
    }

    if (!res.ok) {
      throw new Error(
        `fallback provider returned ${res.status}: ${firstDetail.slice(0, 200)}` +
        (candidates.length ? ` (also tried ${candidates.join(", ")})` : "")
      );
    }
  }


  const json = await res.json();
  const message = json?.choices?.[0]?.message;
  if (!message) throw new Error("fallback provider returned no message");

  // Hand back Gemini's shape so callers cannot tell the difference.
  const parts: ({ text?: string } & Record<string, unknown>)[] = [];
  if (typeof message.content === "string" && message.content.trim()) {
    parts.push({ text: message.content });
  }
  for (const call of message.tool_calls ?? []) {
    let args: Record<string, unknown> = {};
    try { args = JSON.parse(call.function?.arguments || "{}"); } catch { /* keep empty */ }
    parts.push({ functionCall: { name: call.function?.name, args } });
  }

  return {
    model,
    provider: new URL(baseUrl).hostname,
    candidate: {
      content: { role: "model", parts },
      finishReason: json?.choices?.[0]?.finish_reason,
    },
  };
}

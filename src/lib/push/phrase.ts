import type { Signal } from "@/lib/nudges";
import { generateContent, jsonOf, aiConfigured } from "@/lib/ai/gemini";

/**
 * Turn a detected signal into a short coaching push.
 *
 * The signal is already proven true by the rules in nudges.ts — the model only
 * rewrites it in a human voice. If no provider is configured, or the call fails,
 * the signal's own wording is used. A nudge never depends on the model working.
 */
export async function phraseSignal(signal: Signal): Promise<{ title: string; body: string }> {
  const fallback = { title: signal.title, body: signal.body };
  if (!aiConfigured()) return fallback;

  const prompt =
    `You write one push notification for someone's personal finance and habit tracker. ` +
    `You are their coach: direct, specific, never scolding, never chirpy. Money is Ghana cedis (₵).\n\n` +
    `The fact, already verified from their data — do not add to it, soften it, or invent numbers:\n` +
    `${signal.fact}\n\n` +
    `Write a title of at most 40 characters and a body of at most 110 characters. The body must ` +
    `contain the key number from the fact. No emoji, no greeting, no question unless it is the point.`;

  try {
    const result = await generateContent({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.6,
        responseMimeType: "application/json",
        responseSchema: {
          type: "object",
          properties: { title: { type: "string" }, body: { type: "string" } },
          required: ["title", "body"],
        },
      },
      timeoutMs: 8000,
    });

    const parsed = jsonOf<{ title?: string; body?: string }>(result);
    if (!parsed?.title?.trim() || !parsed.body?.trim()) return fallback;

    return {
      title: parsed.title.trim().slice(0, 60),
      body: parsed.body.trim().slice(0, 160),
    };
  } catch {
    return fallback;
  }
}

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { listUsableModels, resolveModel, GeminiError } from "@/lib/ai/gemini";
import { fallbackConfigured, callFallback, listFallbackModels } from "@/lib/ai/fallback";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/ai/models — which models this API key can actually use.
 *
 * Open it while signed in to the gate when an AI surface reports a missing
 * model. The first entry is what the app will pick on its own.
 *
 * The primary provider is the OpenAI-compatible one (AI_FALLBACK_*) whenever it
 * is configured; Gemini backs it up. Set AI_PRIMARY=gemini to swap them.
 */
export async function GET(req: Request) {
  // Admin-only surface: anonymous callers get a 404, never a 401/403.
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse(null, { status: 404 });

  const geminiFirst = process.env.AI_PRIMARY?.trim().toLowerCase() === "gemini";

  // ?test=fallback actually calls the OpenAI-compatible provider, so the wiring
  // can be proven end to end rather than inferred from configuration.
  if (new URL(req.url).searchParams.get("test") === "fallback") {
    if (!fallbackConfigured()) {
      return NextResponse.json(
        { ok: false, error: "No fallback configured. Set AI_FALLBACK_BASE_URL and AI_FALLBACK_API_KEY." },
        { status: 503 }
      );
    }
    const started = Date.now();
    // Report what the provider serves either way: a stale pinned name is the
    // usual cause of failure, and the list is what fixes it.
    const available = await listFallbackModels().catch(() => [] as string[]);
    try {
      const alt = await callFallback({
        systemInstruction: "You are a test harness. Answer with the single word OK.",
        contents: [{ role: "user", parts: [{ text: "Reply with exactly: OK" }] }],
        generationConfig: { temperature: 0 },
        timeoutMs: 15000,
      });
      const text = alt.candidate?.content?.parts?.find((p) => p.text)?.text ?? null;
      return NextResponse.json({
        ok: true,
        provider: alt.provider,
        model: alt.model,
        replied: text,
        ms: Date.now() - started,
        pinned: process.env.AI_FALLBACK_MODEL?.trim() || null,
        available: available.slice(0, 20),
        note: geminiFirst
          ? "This provider answered. It is the backup — AI_PRIMARY=gemini puts Gemini first."
          : "This provider answered. It is the one the app uses by default.",
      });
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          provider: new URL(process.env.AI_FALLBACK_BASE_URL!).hostname,
          model: process.env.AI_FALLBACK_MODEL || "(default)",
          error: err instanceof Error ? err.message : "call failed",
          ms: Date.now() - started,
          pinned: process.env.AI_FALLBACK_MODEL?.trim() || null,
          available: available.slice(0, 20),
          wouldPick: available.length ? available[0] : null,
          hint: available.length
            ? "AI_FALLBACK_MODEL is set to a name this provider does not serve. Unset it to " +
              "auto-select, or pin one of the names in `available`."
            : "Could not list the provider's models — check AI_FALLBACK_API_KEY and BASE_URL.",
        },
        { status: 502 }
      );
    }
  }

  const primary = fallbackConfigured() && !geminiFirst
    ? { provider: new URL(process.env.AI_FALLBACK_BASE_URL!).hostname, kind: "openai-compatible" }
    : { provider: "gemini", kind: "gemini" };

  const fallback = fallbackConfigured()
    ? {
        configured: true,
        host: new URL(process.env.AI_FALLBACK_BASE_URL!).hostname,
        model: process.env.AI_FALLBACK_MODEL || "(provider default)",
        note: geminiFirst
          ? "Backup. Used when Gemini rejects, rate-limits, or stays overloaded."
          : "Primary. Asked first; Gemini answers only if this one fails.",
      }
    : {
        configured: false,
        note: "Set AI_FALLBACK_BASE_URL, AI_FALLBACK_API_KEY and AI_FALLBACK_MODEL to add a " +
              "second provider. It becomes the default unless AI_PRIMARY=gemini.",
      };

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({
      primary,
      gemini: { configured: false, note: "GEMINI_API_KEY is not set." },
      fallback,
    }, { status: fallbackConfigured() ? 200 : 503 });
  }

  try {
    const models = await listUsableModels(apiKey);
    const configured = process.env.GEMINI_MODEL?.trim() || null;

    return NextResponse.json({
      primary,
      configured,
      configuredIsUsable: configured ? models.includes(configured) : null,
      willUse: await resolveModel(apiKey).catch(() => null),
      count: models.length,
      models,
      fallback,
      hint: configured && !models.includes(configured)
        ? `GEMINI_MODEL is set to "${configured}", which this key cannot use. ` +
          `Unset it to auto-select, or set it to one of the names listed above.`
        : "Leave GEMINI_MODEL unset to let the app pick the first usable model.",
    });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 502;
    const message = err instanceof Error ? err.message : "Could not list models.";
    return NextResponse.json({ error: message, primary, fallback }, { status });
  }
}

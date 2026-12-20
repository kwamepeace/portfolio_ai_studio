import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/supabase/server";
import { generateContent, jsonOf, aiConfigured, GeminiError } from "@/lib/ai/gemini";
import type { WeeklyReview } from "@/lib/review";

export const runtime = "nodejs";
// Long enough for one AI call with its retries and hand-off (generateContent budgets 45 s).
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    wins: {
      type: "array",
      items: {
        type: "object",
        properties: { title: { type: "string" }, evidence: { type: "string" } },
        required: ["title", "evidence"],
      },
    },
    drags: {
      type: "array",
      items: {
        type: "object",
        properties: { title: { type: "string" }, evidence: { type: "string" } },
        required: ["title", "evidence"],
      },
    },
    focus: {
      type: "array",
      items: {
        type: "object",
        properties: { commitment: { type: "string" }, why: { type: "string" } },
        required: ["commitment", "why"],
      },
    },
    question: { type: "string" },
  },
  required: ["headline", "wins", "drags", "focus", "question"],
};

const SYSTEM_PROMPT = `You are this person's coach, running their weekly review. You get one calendar
week (Monday to Sunday) of their actual logged activity, the week before it for comparison, and their
standing position. Money is in Ghana cedis (GHS, symbol ₵). Address them as "you".

Coach, don't cheerlead. Say the true thing plainly, including when it is unflattering. Never praise
effort that the numbers do not show. Every claim must cite a figure from the data — if the data does
not support a read, say the week is unreadable rather than inventing a narrative from four data points.

Read the evidence honestly:
- A quiet week in the data may mean a quiet week in life, or it may mean they stopped logging. Missing
  data is not the same as a bad week. If logging dropped (daysPlanned near zero, journalEntries zero,
  few transactions), name that as the finding — a system nobody feeds cannot coach anyone.
- goals carry "selfReportedProgressPct", which is a number they typed and may not have updated. It is
  a claim, not evidence. Judge movement by what actually happened this week.
- If weekComplete is false, the week is only daysElapsed days old and every comparison is a partial
  week against a full one. Say so once, and do not read a shortfall in spending or tasks as progress —
  it may just be days that have not happened yet.
- goals lists open commitments only. goalsMet is goals they marked met inside this week — that is a
  real win, worth naming, and the one place a goal belongs in wins.
- If previousReflection exists, it is what they wrote they would do last week. Check it against what
  the data says they did, and say so directly. That comparison is the most valuable thing you produce.

Sections:
1. headline — one honest sentence on the week, anchored to a real figure.
2. wins — 1 to 3 things that genuinely went well, each with the number that proves it. Return an empty
   array rather than manufacturing a win from a flat week.
3. drags — 1 to 3 things that slipped, each with the number that shows it. Be specific about what, not
   who: "spending on X doubled to ₵N", not "you lack discipline".
4. focus — 2 or 3 commitments for the coming week. Each must be small enough to finish in a week,
   concrete enough to verify by the end of next Sunday, and tied to something in this week's data. No "be more
   consistent". Prefer "clear the 7 tasks you carried over" or "keep eating out under ₵N".
5. question — one short reflective question this week's data actually raises. Something they can only
   answer themselves: about a pattern, a tradeoff, or something the numbers hint at but cannot explain.
   Not rhetorical, not generic.

Keep every field under 240 characters. No preamble, no disclaimers.`;

export async function POST(req: Request) {
  // Admin-only surface: anonymous callers get a 404, never a 401/403.
  // Cookie session from the website, or a bearer token from the Android app.
  const { user } = await getRequestUser(req);
  if (!user) return new NextResponse(null, { status: 404 });

  if (!aiConfigured()) {
    return NextResponse.json(
      {
        error:
          "The coach is not configured. Set AI_FALLBACK_BASE_URL and AI_FALLBACK_API_KEY " +
          "(or GEMINI_API_KEY) to enable it.",
      },
      { status: 503 }
    );
  }

  let review: WeeklyReview;
  try {
    const body = await req.json();
    review = body?.review;
    if (!review || typeof review !== "object" || !review.thisWeek) {
      return NextResponse.json({ error: "Missing weekly data." }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  try {
    const result = await generateContent({
      systemInstruction: SYSTEM_PROMPT,
      contents: [
        {
          role: "user",
          parts: [
            {
              text:
                `Week of ${review.thisWeek.window.from} to ${review.thisWeek.window.to}.
` +
                JSON.stringify(review, null, 2),
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.5,
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
      },
      tier: "deep",
      timeoutMs: 30000,
    });

    const parsed = jsonOf<unknown>(result);
    if (!parsed) {
      return NextResponse.json({ error: "Coach returned unreadable output." }, { status: 502 });
    }

    return NextResponse.json({
      review: parsed,
      model: result.model,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 502;
    const message = err instanceof Error ? err.message : "Could not reach the coach.";
    return NextResponse.json({ error: message }, { status });
  }
}

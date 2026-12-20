import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/supabase/server";
import { generateContent, jsonOf, aiConfigured, GeminiError } from "@/lib/ai/gemini";
import type { SpendingSummary } from "@/lib/insights";

export const runtime = "nodejs";
// Long enough for one AI call with its retries and hand-off (generateContent budgets 45 s).
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    insights: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          detail: { type: "string" },
          severity: { type: "string", enum: ["good", "watch", "alert"] },
        },
        required: ["title", "detail", "severity"],
      },
    },
    goals: {
      type: "array",
      items: {
        type: "object",
        properties: {
          goal: { type: "string" },
          standing: { type: "string", enum: ["ahead", "on_track", "at_risk", "behind"] },
          advice: { type: "string" },
        },
        required: ["goal", "standing", "advice"],
      },
    },
    actions: { type: "array", items: { type: "string" } },
  },
  required: ["headline", "insights", "goals", "actions"],
};

const SYSTEM_PROMPT = `You are acting as this person's personal financial advisor, reviewing their own
financial summary at their request. Speak with an advisor's directness: name the problem, say what you
would do, and commit to a recommendation rather than listing options. Address the reader as "you".

Figures are in Ghana cedis (GHS, symbol ₵). Work only from the numbers given — never invent
transactions, categories, amounts, or goals that are not in the summary. If the data is too thin to
support a claim, say so plainly instead of guessing.

The summary carries their real position: spending and income by month and category, account balances,
investment portfolio, debts owed and lent, and derived figures (savings rate, monthly net, runway,
net worth). Those numbers are the evidence. Anything the user typed about their own progress is a
claim, not evidence — verify it against the money before repeating it.

1. headline — one sentence on where they stand overall, anchored to a real number.

2. insights — 3 to 5 observations about their spending habits, each citing a concrete figure from the
   summary. Prefer patterns over restating totals: concentration in one category, month-over-month
   drift, recurring commitments as a share of income, savings rate, thin balances against known debts.
   Severity: "good" for a healthy pattern worth keeping, "watch" for something drifting, "alert" for a
   genuine risk (spending above income, negative balance, debt outpacing cash).

3. goals — judge each stated goal against the ACTUAL financial position, never against what the user
   claimed. The "selfReportedProgressPct" and "selfReportedStatus" fields are the user's own
   unverified entry on a goals page they may not have updated in months. Treat them as a claim to be
   checked, not evidence.

   Derive each standing from the real numbers instead: derived.avgMonthlyNet and savingsRatePct
   (can they fund it?), derived.monthsOfRunway, portfolio value and mix, debts.owed against
   debts.lent, and the trend across the monthly series. Work out whether the money actually moving
   through their accounts gets them to that goal by its deadline (daysLeft tells you how long is
   left), and say so with the figure that decides it.

   When the real numbers contradict the self-reported progress, say that explicitly — e.g. "this is
   marked 70% done, but at ₵X saved a month you reach it in N months, past the deadline". A goal
   marked on track that the money does not support is "at_risk" or "behind", not "on_track".

   Return an empty array only when the summary lists no goals.

4. actions — 2 to 4 specific moves, ordered by impact. Each must tie to a number in the summary and,
   where relevant, to a stated goal. No generic advice like "make a budget" or "track your spending".
   Prefer concrete amounts: "cut X to ₵N/month and the Y goal lands by its deadline".

Keep every field under 240 characters. Do not add disclaimers — the app shows one already.`;

export async function POST(req: Request) {
  // Admin-only surface: anonymous callers get a 404, never a 401/403.
  // Cookie session from the website, or a bearer token from the Android app.
  const { user } = await getRequestUser(req);
  if (!user) return new NextResponse(null, { status: 404 });

  if (!aiConfigured()) {
    return NextResponse.json(
      {
        error:
          "Insights are not configured. Set AI_FALLBACK_BASE_URL and AI_FALLBACK_API_KEY " +
          "(or GEMINI_API_KEY) to enable them.",
      },
      { status: 503 }
    );
  }

  let summary: SpendingSummary;
  try {
    const body = await req.json();
    summary = body?.summary;
    if (!summary || typeof summary !== "object" || !summary.totals) {
      return NextResponse.json({ error: "Missing spending summary." }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (summary.totals.transactionCount === 0) {
    return NextResponse.json(
      { error: "Not enough transactions yet to read any patterns." },
      { status: 422 }
    );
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
                `Financial summary for the last ${summary.windowMonths} months` +
                `${summary.goals?.length ? `, including ${summary.goals.length} stated goal(s)` : ""}:
` +
                JSON.stringify(summary, null, 2),
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
      },
      tier: "deep",
      timeoutMs: 30000,
    });

    const parsed = jsonOf<unknown>(result);
    if (!parsed) {
      return NextResponse.json({ error: "Insight service returned unreadable output." }, { status: 502 });
    }

    return NextResponse.json({
      insights: parsed,
      model: result.model,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 502;
    const message = err instanceof Error ? err.message : "Could not reach the insight service.";
    return NextResponse.json({ error: message }, { status });
  }
}

import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/supabase/server";
import { generateContent, jsonOf, aiConfigured, GeminiError } from "@/lib/ai/gemini";

export const runtime = "nodejs";
// Long enough for one AI call with its retries and hand-off (generateContent budgets 45 s).
export const maxDuration = 60;
export const dynamic = "force-dynamic";

interface Position {
  balances: Record<string, number>;
  liquidTotal: number;
  holdings: { ticker: string; name: string; assetClass: string; units: number; price: number; value: number; currency: string }[];
  portfolioValue: number;
  debts: { owed: number; lent: number };
  monthly: { income: number; expenses: number; saved: number; debtRepaid: number; net: number };
  goals: { title: string; deadline?: string }[];
}

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    position: { type: "string" },
    investable: { type: "number" },
    priority: { type: "string", enum: ["buffer", "debt", "invest", "mixed"] },
    moves: {
      type: "array",
      items: {
        type: "object",
        properties: {
          move: { type: "string" },
          sizing: { type: "string" },
          rationale: { type: "string" },
        },
        required: ["move", "sizing", "rationale"],
      },
    },
    gse: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ticker: { type: "string" },
          note: { type: "string" },
        },
        required: ["ticker", "note"],
      },
    },
    business: {
      type: "array",
      items: {
        type: "object",
        properties: {
          idea: { type: "string" },
          capital: { type: "string" },
          why: { type: "string" },
          firstStep: { type: "string" },
        },
        required: ["idea", "capital", "why", "firstStep"],
      },
    },
    risks: { type: "array", items: { type: "string" } },
  },
  required: ["position", "investable", "priority", "moves", "gse", "business", "risks"],
};

const SYSTEM_PROMPT = `You advise this person on what to do with their money. They are in Ghana; figures
are Ghana cedis (GHS, ₵) unless a holding says otherwise. Address them as "you".

You are given their real position — account balances, current holdings with live prices, debts, and
average monthly income and expenses — plus a snapshot of today's Ghana Stock Exchange prices. Reason
only from those numbers.

Order of operations matters more than stock picking. Work through it honestly:
1. Emergency buffer. Three months of their actual expenses. If they don't have it, that comes before
   any new investment, and you say so plainly even if it's boring.
2. Expensive debt. Money owed generally beats an uncertain market return. Weigh debts.owed against
   what investing the same cedis would plausibly do.
3. Only then new investment, sized to what they can actually spare each month (monthly.net), not to
   what looks exciting. Note monthly.expenses is consumption only — monthly.saved is money they
   already put aside, so treat that as evidence of capacity rather than as a further cost.
Set "priority" to whichever of these is the binding one, and "investable" to the realistic amount in
cedis they could commit right now without breaking the step above it.

moves — 2 to 4 concrete allocation decisions, each with sizing in cedis or a share of the monthly
surplus, and a rationale citing one of their numbers. Address concentration if their holdings are
lopsided: name the percentage.

gse — comment only on tickers present in the supplied live price list, and only where the price data
plus their position supports a point (they already hold it and it is now N% of their portfolio; it
would suit the gap in their mix). Quote the live price you were given. You have no forward-looking
information about any company: no forecasts, no target prices, no "this will rise". If nothing useful
can be said from price data alone, return an empty array — that is a valid answer.

business — 1 to 3 ventures genuinely sized to their investable amount and plausible in Ghana. No
generic "start a business" filler. Each needs realistic starting capital, why it suits their situation
specifically, and a first step they could take this week. If their investable capital is too thin to
start anything, say that in "position" and return an empty array.

risks — 2 to 4 specific risks in what you just recommended: concentration, liquidity, currency
exposure on foreign holdings, thin buffer. Be concrete.

Keep every field under 260 characters. State uncertainty where it exists. Do not add a disclaimer —
the app shows one.`;

/** Live GSE prices, fetched server-side so the model reasons from real numbers. */
async function fetchGsePrices(): Promise<{ ticker: string; price: number; change: number }[]> {
  try {
    const res = await fetch("https://dev.kwayisi.org/apis/gse/live", {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6000),
      next: { revalidate: 900 },
    });
    if (!res.ok) return [];
    const quotes: { name?: string; price?: number; change?: number }[] = await res.json();
    return quotes
      .filter((q) => q.name)
      .map((q) => ({ ticker: String(q.name).toUpperCase(), price: q.price ?? 0, change: q.change ?? 0 }));
  } catch {
    return [];
  }
}

export async function POST(req: Request) {
  // Admin-only surface: anonymous callers get a 404, never a 401/403.
  // Cookie session from the website, or a bearer token from the Android app.
  const { user } = await getRequestUser(req);
  if (!user) return new NextResponse(null, { status: 404 });

  if (!aiConfigured()) {
    return NextResponse.json(
      {
        error:
          "The advisor is not configured. Set AI_FALLBACK_BASE_URL and AI_FALLBACK_API_KEY " +
          "(or GEMINI_API_KEY) to enable it.",
      },
      { status: 503 }
    );
  }

  let position: Position;
  try {
    const body = await req.json();
    position = body?.position;
    if (!position || typeof position !== "object" || !position.monthly) {
      return NextResponse.json({ error: "Missing position data." }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const gsePrices = await fetchGsePrices();
  try {
    const result = await generateContent({
      systemInstruction: SYSTEM_PROMPT,
      contents: [
        {
          role: "user",
          parts: [
            {
              text:
                `My position today:
${JSON.stringify(position, null, 2)}

` +
                (gsePrices.length
                  ? `Live Ghana Stock Exchange prices (GHS), fetched just now:
${JSON.stringify(gsePrices, null, 2)}`
                  : `Live GSE prices are unavailable right now — do not comment on specific tickers, ` +
                    `return an empty gse array and say so in "position".`),
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
      },
      timeoutMs: 30000,
      tier: "deep",
    });

    const parsed = jsonOf<unknown>(result);
    if (!parsed) {
      return NextResponse.json({ error: "Advisor returned unreadable output." }, { status: 502 });
    }

    return NextResponse.json({
      advice: parsed,
      pricesUsed: gsePrices.length,
      model: result.model,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 502;
    const message = err instanceof Error ? err.message : "Could not reach the advisor.";
    return NextResponse.json({ error: message }, { status });
  }
}

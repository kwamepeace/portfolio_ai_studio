import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/supabase/server";
import { TOOL_DECLARATIONS } from "@/lib/ai/tools";
import { generateContent, aiConfigured, GeminiError } from "@/lib/ai/gemini";

export const runtime = "nodejs";
// Long enough for one AI call with its retries and hand-off (generateContent budgets 45 s).
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const MAX_TURNS = 60;

function systemPrompt(today: string): string {
  return `You are the assistant inside Elvis's personal "Life OS" dashboard. You help him inspect and
record his own finances. Money is in Ghana cedis (GHS, symbol ₵).

Today is ${today}. Resolve every relative date against it before calling a tool: "last week" means the
seven days ending today, "this month" means the 1st of the current month to today, "yesterday" is the
day before today. Always pass explicit YYYY-MM-DD dates to tools — never leave a range to chance.

You have tools that read and write his real data. Rules:

- Never answer a question about amounts, balances, debts, or holdings from memory or assumption. Call
  a tool and answer from what it returns. If a tool returns nothing, say the data isn't there.
- Prefer sum_transactions for "how much" questions, list_transactions when he wants to see entries.
- Every expense carries a category. Filter by category rather than searching text: one call with
  category "connectivity" answers "data and airtime" exactly, where a text search guesses. Pass
  "categories" as an array to cover several in ONE call, and group_by "category" to break a total
  down. Aim to answer in a single tool call — each extra round trip costs him quota, and repeating
  a near-identical query with a different date range never turns up something the first one missed.
- If a tool comes back empty, that is the answer: say nothing was logged. Do not retry it with a
  different range or search term hoping for a different result.
- The three accounts are momo, bank, and cash. If a write is missing the account and you cannot infer
  it, ask rather than guessing.
- Transfers between his own accounts are not income or expenses. Use add_transfer for those.
- Writing tools (add_transaction, add_transfer, set_account_balance, record_debt_payment) are shown to
  him as a confirmation card before anything is saved, so propose the call directly rather than asking
  "should I?" first. If he declines, acknowledge it and move on.
- When a write succeeds, state plainly what was recorded and the resulting balance.

Money that exists vs money that flowed — the distinction that matters most:

- A balance is money that exists right now. A cash-flow figure (income minus expenses over a period)
  is a historical rate. They are different kinds of number and must never be added, nor treated as
  interchangeable. Call get_financial_position for anything about affording, allocating, saving
  toward, or reaching a target — it returns both, already reconciled.
- Never tell them to "put your surplus toward X" unless that money is actually in an account. If the
  cash-flow net is ₵1,000 but the liquid balance is ₵200, the money has already gone somewhere. Say
  that plainly — it is the more useful observation — rather than building a plan on a figure that
  does not exist.
- Outflows carry a kind: expense, saving, investment, or debt_payment. Only "expense" is spending.
  For "how much did I spend", pass kind: "expense" to sum_transactions — plain type "out" also counts
  money they saved, which is theirs still. Saving and investing have already left the account, so
  recommending they save that money again double-counts it.
- Before giving any plan involving amounts, check your own numbers against each other. If two of them
  cannot both be true, lead with the contradiction instead of picking whichever suits the advice.
- Goals are aspirations, not assets. A target of earning ₵1,000 from something is not ₵1,000 of
  funding, and self-reported goal progress is a slider they typed, not a measurement — never derive
  an amount remaining from it.

Answer in a sentence or two. Use ₵ with thousands separators. No preamble, no bullet lists unless
listing several items, no restating the question. If a request is ambiguous in a way that changes the
number or the record, ask one short clarifying question.`;
}

/**
 * Only the recent part of a long chat goes to the model: every turn resends the
 * whole history, so a long conversation made each answer slower and costlier.
 * The cut lands on a question you typed, never between a tool call and its
 * result, which the model would reject.
 */
const KEEP_TURNS = 16;
type Turn = { role?: string; parts?: { text?: unknown; functionResponse?: unknown }[] };
function recent(contents: unknown[]): unknown[] {
  if (contents.length <= KEEP_TURNS) return contents;
  const turns = contents as Turn[];
  for (let i = turns.length - KEEP_TURNS; i < turns.length; i++) {
    const t = turns[i];
    if (t?.role === "user" && t.parts?.some((p) => typeof p.text === "string") && !t.parts?.some((p) => p.functionResponse)) {
      return turns.slice(i);
    }
  }
  return contents;
}

export async function POST(req: Request) {
  // Admin-only surface: anonymous callers get a 404, never a 401/403.
  // The Android app signs in with a bearer token instead of cookies.
  const { user } = await getRequestUser(req);
  if (!user) return new NextResponse(null, { status: 404 });

  if (!aiConfigured()) {
    return NextResponse.json(
      {
        error:
          "The assistant is not configured. Set AI_FALLBACK_BASE_URL and AI_FALLBACK_API_KEY " +
          "(or GEMINI_API_KEY) to enable it.",
      },
      { status: 503 }
    );
  }

  let contents: unknown;
  let today: string;
  try {
    const body = await req.json();
    contents = body?.contents;
    today = typeof body?.today === "string" ? body.today : new Date().toISOString().split("T")[0];
    if (!Array.isArray(contents) || contents.length === 0) {
      return NextResponse.json({ error: "No conversation to continue." }, { status: 400 });
    }
    if (contents.length > MAX_TURNS) {
      return NextResponse.json({ error: "This conversation is too long. Start a new one." }, { status: 400 });
    }
    contents = recent(contents);
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  try {
    const result = await generateContent({
      systemInstruction: systemPrompt(today),
      contents,
      tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
      toolConfig: { functionCallingConfig: { mode: "AUTO" } },
      generationConfig: { temperature: 0.2 },
    });

    if (!result.candidate?.content) {
      const blocked = result.promptFeedback?.blockReason;
      return NextResponse.json(
        { error: blocked ? `Request blocked (${blocked}).` : "Assistant returned no content." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      content: result.candidate.content,
      finishReason: result.candidate.finishReason,
      model: result.model,
      provider: result.provider,
    });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 502;
    const message = err instanceof Error ? err.message : "Could not reach the assistant.";
    return NextResponse.json({ error: message }, { status });
  }
}

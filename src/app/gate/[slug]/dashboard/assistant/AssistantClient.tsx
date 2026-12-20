"use client";

import { useEffect, useRef, useState } from "react";
import { executeTool, describeMutation, MUTATING_TOOLS } from "@/lib/ai/tools";
import { quickAnswer } from "@/lib/ai/quickAnswer";

/**
 * Gemini content parts we care about.
 *
 * The index signature on Part is critical: thinking models attach a
 * `thought_signature` (and sometimes `thought`) to functionCall parts.
 * If these are stripped the next request is rejected with a 400.
 * Keeping `[key: string]: unknown` lets JSON.stringify preserve every
 * field the API returned, while still giving us typed access to the
 * three fields the UI actually reads.
 */
interface FunctionCall { name: string; args: Record<string, unknown> }
interface Part {
  text?: string;
  functionCall?: FunctionCall;
  functionResponse?: { name: string; response: Record<string, unknown> };
  [key: string]: unknown;
}
interface Content { role: "user" | "model"; parts: Part[] }

/** What the transcript shows. Tool activity is summarised, not dumped. */
interface Bubble {
  id: string;
  role: "user" | "assistant" | "tool" | "error";
  text: string;
  /** Who produced this answer, shown so it is never a mystery. */
  source?: { label: string; local: boolean };
}

interface PendingWrite {
  calls: FunctionCall[];
  modelContent: Content;
}

/* The first four are answered locally, without an API call. */
const SUGGESTIONS = [
  "How much did I spend on food this month?",
  "My average income over the past 4 months",
  "My stock profit from February to May",
  "What's my net worth?",
  "Add an income of 200 cedis to momo from Dad",
];

/* Each round is an API call against a free-tier quota, and with category
   filtering one call should answer most questions. */
const MAX_TOOL_ROUNDS = 4;

let bubbleSeq = 0;
const nextId = () => `b${++bubbleSeq}`;

/**
 * Keeping the conversation across navigations.
 *
 * The chat lived in React state alone, so stepping to Finance and back lost it
 * — including answers worth re-reading. It is saved to this device only: the
 * transcript quotes real figures, and there is no reason for it to travel to a
 * server that already holds the underlying data.
 *
 * Only the visible transcript and the model history are stored. A pending
 * confirmation is deliberately not, so a write can never be resurrected and
 * approved after the fact.
 */
const STORE_KEY = "lifeos:assistant:v1";
const MAX_STORED_BUBBLES = 200;

interface StoredChat { bubbles: Bubble[]; history: Content[]; at: string }

function loadStored(): StoredChat | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredChat;
    if (!Array.isArray(parsed?.bubbles) || !Array.isArray(parsed?.history)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveStored(bubbles: Bubble[], history: Content[]): void {
  try {
    if (bubbles.length === 0) {
      localStorage.removeItem(STORE_KEY);
      return;
    }
    localStorage.setItem(STORE_KEY, JSON.stringify({
      bubbles: bubbles.slice(-MAX_STORED_BUBBLES),
      history: history.slice(-40),
      at: new Date().toISOString(),
    } satisfies StoredChat));
  } catch {
    /* quota or private mode — the chat simply won't survive a reload */
  }
}

/**
 * The model writes light markdown (**bold** around figures). Render just that,
 * rather than showing raw asterisks — anything richer isn't worth a parser.
 */
function renderText(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((chunk, i) =>
    chunk.startsWith("**") && chunk.endsWith("**") && chunk.length > 4
      ? <strong key={i}>{chunk.slice(2, -2)}</strong>
      : <span key={i}>{chunk}</span>
  );
}

export default function AssistantClient() {
  const [history, setHistory] = useState<Content[]>([]);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [restoredAt, setRestoredAt] = useState<string>("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingWrite | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const [awayFromEnd, setAwayFromEnd] = useState(false);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || !stickToBottomRef.current) return;
    scroll.scrollTo({ top: scroll.scrollHeight, behavior: "smooth" });
  }, [bubbles, pending, busy]);

  function handleChatScroll() {
    const scroll = scrollRef.current;
    if (!scroll) return;

    // New replies should follow the conversation only while the user is already
    // near the end. This prevents an incoming tool/result bubble from pulling
    // the pane back down while an older message is being read.
    const distanceFromBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 96;
    setAwayFromEnd(distanceFromBottom > 240);
  }

  function jumpToLatest() {
    const scroll = scrollRef.current;
    if (!scroll) return;
    stickToBottomRef.current = true;
    scroll.scrollTo({ top: scroll.scrollHeight, behavior: "smooth" });
  }

  useEffect(() => {
    const page = pageRef.current;
    const scroll = scrollRef.current;
    if (!page || !scroll) return;

    // A wheel/trackpad gesture over the header or composer is routed to the
    // conversation, since nothing else on this pane scrolls. Gestures over the
    // list itself are left to the browser: taking those over replaced native
    // inertial scrolling with instant jumps, which is what made the chat feel
    // like it would only move by dragging the scrollbar.
    const handleWheel = (event: WheelEvent) => {
      if (event.target instanceof Node && scroll.contains(event.target)) return;
      if (event.ctrlKey || event.deltaY === 0 || scroll.scrollHeight <= scroll.clientHeight) return;

      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 18
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? scroll.clientHeight
          : 1;
      const maxScrollTop = scroll.scrollHeight - scroll.clientHeight;
      const nextScrollTop = Math.max(0, Math.min(maxScrollTop, scroll.scrollTop + event.deltaY * unit));

      if (nextScrollTop === scroll.scrollTop) return;
      event.preventDefault();
      scroll.scrollTop = nextScrollTop;
    };

    page.addEventListener("wheel", handleWheel, { passive: false });
    return () => page.removeEventListener("wheel", handleWheel);
  }, []);

  // Bring back the last conversation, so leaving the page does not lose it.
  useEffect(() => {
    const stored = loadStored();
    if (!stored) return;
    // Keep bubble ids unique against the counter this session will hand out.
    bubbleSeq = Math.max(bubbleSeq, stored.bubbles.length);
    setBubbles(stored.bubbles);
    setHistory(stored.history);
    setRestoredAt(stored.at);
  }, []);

  useEffect(() => {
    saveStored(bubbles, history);
  }, [bubbles, history]);

  const say = (role: Bubble["role"], text: string, source?: Bubble["source"]) =>
    setBubbles((b) => [...b, { id: nextId(), role, text, source }]);

  /** One call to the model. Returns its content, or null once an error is shown. */
  /** Set from the last reply, so the bubble can say which model answered. */
  const lastSource = useRef<Bubble["source"]>(undefined);

  async function callModel(contents: Content[]): Promise<Content | null> {
    const res = await fetch("/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents, today: new Date().toISOString().split("T")[0] }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      // A 504 with no JSON is the platform's own time limit, not our route.
      say("error", json.error || (res.status === 504
        ? "The AI took too long to answer. Try again in a moment, or ask something narrower."
        : `Request failed (${res.status}).`));
      return null;
    }
    // The route reports which provider actually served the request, so the
    // label follows whichever one answered.
    lastSource.current = {
      label: json.provider ? `${json.model} · ${json.provider}` : (json.model ?? "the assistant"),
      local: false,
    };
    return json.content as Content;
  }

  /**
   * Drive the model until it answers in words. Read-only tools run straight
   * away; anything that writes stops the loop and waits for confirmation.
   */
  async function runLoop(startContents: Content[]) {
    let contents = startContents;

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const content = await callModel(contents);
      if (!content) return contents;

      const calls = (content.parts ?? [])
        .map((p) => p.functionCall)
        .filter((c): c is FunctionCall => !!c);

      const text = (content.parts ?? []).map((p) => p.text).filter(Boolean).join("\n").trim();

      if (calls.length === 0) {
        if (text) say("assistant", text, lastSource.current);
        return [...contents, content];
      }

      if (text) say("assistant", text, lastSource.current);

      const writes = calls.filter((c) => MUTATING_TOOLS.has(c.name));
      if (writes.length > 0) {
        // Hand back to the user before touching their records.
        setPending({ calls: writes, modelContent: content });
        return [...contents, content];
      }

      const responseParts: Part[] = [];
      for (const call of calls) {
        say("tool", toolLabel(call));
        const result = await executeTool(call.name, call.args ?? {});
        responseParts.push({ functionResponse: { name: call.name, response: result } });
      }

      contents = [...contents, content, { role: "user", parts: responseParts }];
    }

    say("error", "I could not settle this in a few lookups — try naming a category or a tighter date range.");
    return contents;
  }

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy || pending) return;

    stickToBottomRef.current = true;
    setInput("");
    say("user", trimmed);
    setBusy(true);

    // Most questions here are a database query wearing a sentence. Answering
    // those locally costs nothing, returns instantly, works offline, and keeps
    // the per-minute API quota for the questions that genuinely need a model.
    try {
      const quick = await quickAnswer(trimmed);
      if (quick) {
        say("tool", quick.toolLabel);
        say("assistant", quick.text, { label: "worked out on your device", local: true });
        setBusy(false);
        return;
      }
    } catch { /* fall through to the model */ }

    const contents: Content[] = [...history, { role: "user", parts: [{ text: trimmed }] }];
    try {
      const next = await runLoop(contents);
      setHistory(next);
    } catch (err) {
      say("error", err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  /** Apply or reject the writes the model proposed, then let it respond. */
  async function resolvePending(approved: boolean) {
    if (!pending) return;
    stickToBottomRef.current = true;
    const { calls, modelContent } = pending;
    setPending(null);
    setBusy(true);

    try {
      const responseParts: Part[] = [];
      for (const call of calls) {
        if (!approved) {
          responseParts.push({
            functionResponse: {
              name: call.name,
              response: { ok: false, cancelled: true, error: "The user declined this change." },
            },
          });
          continue;
        }
        say("tool", toolLabel(call));
        const result = await executeTool(call.name, call.args ?? {});
        responseParts.push({ functionResponse: { name: call.name, response: result } });
      }

      if (!approved) say("tool", "Cancelled — nothing was saved.");

      const contents: Content[] = [...history, modelContent, { role: "user", parts: responseParts }];
      const next = await runLoop(contents);
      setHistory(next);
    } catch (err) {
      say("error", err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    stickToBottomRef.current = true;
    setHistory([]);
    setBubbles([]);
    setPending(null);
    setRestoredAt("");
    try { localStorage.removeItem(STORE_KEY); } catch { /* nothing to clear */ }
  }

  return (
    <div className="admin-page chat-page" ref={pageRef}>
      <div className="admin-page-header">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
          <div>
            <h1 className="lg-large-title">Ask AI</h1>
            <p className="admin-page-sub" style={{ margin: 0 }}>
              {restoredAt
                ? `Continuing your chat from ${new Date(restoredAt).toLocaleString()} — kept on this device.`
                : "Ask about your money, or tell it what to record."}
            </p>
          </div>
          {bubbles.length > 0 && (
            <button className="btn btn-outline" style={{ fontSize: "0.82rem", padding: "0.4rem 1rem" }} onClick={reset}>
              <i className="fas fa-rotate-left" style={{ marginRight: "0.4rem" }} />New chat
            </button>
          )}
        </div>
      </div>

      <div className="glass-card chat-card">
        <div
          className="chat-scroll"
          ref={scrollRef}
          onScroll={handleChatScroll}
          role="log"
          aria-live="polite"
          aria-label="Assistant conversation"
          tabIndex={0}
        >
          {bubbles.length === 0 && !busy && (
            <div className="chat-empty">
              <i className="fas fa-comments" />
              <p>
                Ask a question or give an instruction. It reads your real data before answering —
                and the everyday questions are worked out on your device, so they come back
                instantly and cost nothing.
              </p>
              <div className="chat-suggestions">
                {SUGGESTIONS.map((s) => (
                  <button key={s} onClick={() => send(s)}>{s}</button>
                ))}
              </div>
            </div>
          )}

          {bubbles.map((b) => {
            if (b.role === "tool") {
              return (
                <div key={b.id} className="chat-tool">
                  <i className="fas fa-database" /> {b.text}
                </div>
              );
            }
            if (b.role === "error") {
              return (
                <div key={b.id} className="chat-error">
                  <i className="fas fa-triangle-exclamation" /> {b.text}
                </div>
              );
            }
            return (
              <div key={b.id} className="chat-bubble-wrap">
                <div className={`chat-bubble chat-${b.role}`}>
                  {b.role === "assistant" ? renderText(b.text) : b.text}
                </div>
                {b.source && (
                  <span className={`chat-source${b.source.local ? " chat-source-local" : ""}`}>
                    <i className={b.source.local ? "fas fa-microchip" : "fas fa-cloud"} />
                    {b.source.label}
                  </span>
                )}
              </div>
            );
          })}

          {pending && (
            <div className="chat-confirm">
              <div className="chat-confirm-head">
                <i className="fas fa-pen-to-square" />
                Confirm {pending.calls.length > 1 ? `these ${pending.calls.length} changes` : "this change"}
              </div>
              <ul>
                {pending.calls.map((c, i) => (
                  <li key={i}>{describeMutation(c.name, c.args ?? {})}</li>
                ))}
              </ul>
              <div className="chat-confirm-actions">
                <button className="btn btn-primary" onClick={() => resolvePending(true)}>
                  <i className="fas fa-check" style={{ marginRight: "0.4rem" }} />Save it
                </button>
                <button className="btn btn-outline" onClick={() => resolvePending(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          {busy && (
            <div className="chat-tool">
              <i className="fas fa-circle-notch fa-spin" /> Thinking…
            </div>
          )}
        </div>

        {awayFromEnd && (
          <button type="button" className="chat-jump" onClick={jumpToLatest} aria-label="Jump to latest message">
            <i className="fas fa-arrow-down" aria-hidden="true" /> Latest
          </button>
        )}

        <form
          className="chat-input-row"
          onSubmit={(e) => { e.preventDefault(); send(input); }}
        >
          <input
            className="form-control"
            placeholder={pending ? "Confirm or cancel above first…" : "Ask about your money…"}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={busy || !!pending}
          />
          <button type="submit" className="btn btn-primary" disabled={busy || !!pending || !input.trim()}>
            <i className="fas fa-paper-plane" />
          </button>
        </form>
      </div>

      <p className="chat-disclaimer">
        Reads and writes your real records. Anything that changes data asks you first. Only the data a
        question needs is sent for analysis — not your vault, journal, or passwords.
      </p>
    </div>
  );
}

/** Human-readable line for a read-only tool run. */
function toolLabel(call: FunctionCall): string {
  const a = call.args ?? {};
  switch (call.name) {
    case "sum_transactions":
    case "list_transactions": {
      const range = a.from && a.to ? ` ${a.from} → ${a.to}` : a.from ? ` since ${a.from}` : "";
      const kind = a.type === "in" ? "income" : a.type === "out" ? "expenses" : "transactions";
      return `Reading ${kind}${range}`;
    }
    case "get_account_balances": return "Reading account balances";
    case "list_debts":           return "Reading debts";
    case "list_investments":     return "Reading investments";
    case "list_goals":           return "Reading goals";
    case "list_subscriptions":   return "Reading subscriptions";
    case "add_transaction":      return "Saving transaction";
    case "add_transfer":         return "Saving transfer";
    case "set_account_balance":  return "Updating balance";
    case "record_debt_payment":  return "Recording debt payment";
    default:                     return `Running ${call.name}`;
  }
}

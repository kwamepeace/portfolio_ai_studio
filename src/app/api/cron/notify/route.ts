import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { sendToSubscriptions, type PushSub, type PushPayload } from "@/lib/push/server";
import { sendToFcmTokens, type FcmToken } from "@/lib/push/fcm";
import type { BoardCardPlain, BoardStatus } from "@/lib/types/board";
import { detectSignals, type NudgeInput, type NudgeTxn } from "@/lib/nudges";
import { kindOf } from "@/lib/money";
import { phraseSignal } from "@/lib/push/phrase";
import { weekKey } from "@/lib/goals";

export const runtime = "nodejs";

// Notifications are timed in UTC. This user is in Ghana (UTC+0) so UTC == local.
const AGENDA_HOUR = 7; // morning summary
const DUE_HOUR = 8;    // due-today reminders
const NUDGE_HOUR = 18; // one proactive coaching nudge per day

interface CardRow { id: string; user_id: string; status: BoardStatus; encrypted_data: string }
interface Candidate { user_id: string; key: string; payload: PushPayload }

function parse(raw: string): BoardCardPlain | null {
  try { return JSON.parse(raw) as BoardCardPlain; } catch { return null; }
}

export async function POST(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("x-cron-secret") !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const supabase = await createServiceClient();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const hh = now.getUTCHours();
  const mm = now.getUTCMinutes();
  const minutesNow = hh * 60 + mm;

  const [{ data: cards }, { data: subs }, { data: prefsRows }, { data: fcmRows }] = await Promise.all([
    supabase.from("board_cards").select("id, user_id, status, encrypted_data"),
    supabase.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth"),
    supabase.from("notification_prefs").select("user_id, timeblock, due, agenda"),
    // The Android app's devices, reached through FCM rather than web push.
    supabase.from("fcm_tokens").select("id, user_id, token"),
  ]);

  const fcmByUser = new Map<string, FcmToken[]>();
  for (const t of (fcmRows ?? []) as (FcmToken & { user_id: string })[]) {
    const arr = fcmByUser.get(t.user_id) ?? [];
    arr.push({ id: t.id, token: t.token });
    fcmByUser.set(t.user_id, arr);
  }

  const prefsByUser = new Map<string, { timeblock: boolean; due: boolean; agenda: boolean }>();
  for (const r of (prefsRows ?? []) as { user_id: string; timeblock: boolean; due: boolean; agenda: boolean }[]) {
    prefsByUser.set(r.user_id, { timeblock: r.timeblock, due: r.due, agenda: r.agenda });
  }
  const prefOf = (uid: string) => prefsByUser.get(uid) ?? { timeblock: true, due: true, agenda: true };

  const subsByUser = new Map<string, PushSub[]>();
  for (const s of (subs ?? []) as (PushSub & { user_id: string })[]) {
    const arr = subsByUser.get(s.user_id) ?? [];
    arr.push({ id: s.id, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth });
    subsByUser.set(s.user_id, arr);
  }


  if (subsByUser.size === 0 && fcmByUser.size === 0) return NextResponse.json({ ok: true, sent: 0 });

  const candidates: Candidate[] = [];
  const agendaCount = new Map<string, number>();

  for (const row of (cards ?? []) as CardRow[]) {
    if (row.status === "done") continue;
    const p = parse(row.encrypted_data);
    if (!p) continue;

    // Time-block reminder — fires X minutes before the start time (per card offset)
    if (p.scheduled_date === today && p.scheduled_start && prefOf(row.user_id).timeblock) {
      const [sh, sm] = p.scheduled_start.split(":").map(Number);
      const startMin = sh * 60 + sm;
      const offset = p.remind_offset_min ?? 0;
      const target = startMin - offset;
      if (minutesNow - target >= 0 && minutesNow - target < 2) {
        const body = offset > 0 ? `Starts in ${offset} min (${p.scheduled_start})` : `Scheduled for ${p.scheduled_start}`;
        candidates.push({
          user_id: row.user_id,
          key: `tb:${row.id}:${today}`,
          payload: { title: `⏰ ${p.title}`, body, url: "/", tag: `tb-${row.id}` },
        });
      }
    }

    // Due-today reminder — fires once at DUE_HOUR
    if (p.due_date === today && hh === DUE_HOUR && mm < 2 && prefOf(row.user_id).due) {
      candidates.push({
        user_id: row.user_id,
        key: `due:${row.id}:${today}`,
        payload: { title: "📅 Due today", body: p.title, url: "/", tag: `due-${row.id}` },
      });
    }

    // Tally for the daily agenda
    if (p.scheduled_date === today || p.due_date === today) {
      agendaCount.set(row.user_id, (agendaCount.get(row.user_id) ?? 0) + 1);
    }
  }

  // Daily agenda — one summary per user at AGENDA_HOUR
  if (hh === AGENDA_HOUR && mm < 2) {
    for (const [user_id, count] of agendaCount) {
      if (!prefOf(user_id).agenda) continue;
      candidates.push({
        user_id,
        key: `agenda:${user_id}:${today}`,
        payload: { title: "📋 Today's agenda", body: `You have ${count} task${count === 1 ? "" : "s"} scheduled today.`, url: "/", tag: "agenda" },
      });
    }
  }

  // ── Proactive coaching nudge — one per day, strongest signal only ──────
  if (hh === NUDGE_HOUR && mm < 2) {
    const userIds = new Set([...subsByUser.keys(), ...fcmByUser.keys()]);
    for (const user_id of userIds) {
      try {
        const input = await loadNudgeInput(supabase, user_id);
        const [top] = detectSignals(input, now);
        if (!top) continue;
        const { title, body } = await phraseSignal(top);
        candidates.push({
          user_id,
          key: `nudge:${user_id}:${top.key}`,
          payload: { title, body, url: top.url, tag: "nudge" },
        });
      } catch (err) {
        console.error("Nudge detection failed for", user_id, err);
      }
    }
  }

  if (candidates.length === 0) return NextResponse.json({ ok: true, sent: 0 });

  // Atomic dedupe: only rows that are newly inserted should actually send.
  const { data: inserted, error: logErr } = await supabase
    .from("notification_log")
    .upsert(
      candidates.map((c) => ({ user_id: c.user_id, dedupe_key: c.key, title: c.payload.title })),
      { onConflict: "dedupe_key", ignoreDuplicates: true }
    )
    .select("dedupe_key");
  if (logErr) return NextResponse.json({ error: logErr.message }, { status: 500 });

  const newKeys = new Set((inserted ?? []).map((r) => r.dedupe_key));
  const toSend = candidates.filter((c) => newKeys.has(c.key));

  let sent = 0;
  const dead: string[] = [];
  const deadFcm: string[] = [];
  for (const c of toSend) {
    const userSubs = subsByUser.get(c.user_id);
    if (userSubs?.length) {
      const gone = await sendToSubscriptions(userSubs, c.payload);
      dead.push(...gone);
      sent += userSubs.length - gone.length;
    }
    const tokens = fcmByUser.get(c.user_id);
    if (tokens?.length) {
      const gone = await sendToFcmTokens(tokens, c.payload);
      deadFcm.push(...gone);
      sent += tokens.length - gone.length;
    }
  }
  if (dead.length) await supabase.from("push_subscriptions").delete().in("id", dead);
  if (deadFcm.length) await supabase.from("fcm_tokens").delete().in("id", deadFcm);

  return NextResponse.json({ ok: true, sent });
}

/** Pull just enough of one user's data to run signal detection. */
async function loadNudgeInput(
  supabase: Awaited<ReturnType<typeof createServiceClient>>,
  userId: string
): Promise<NudgeInput> {
  const since = new Date();
  since.setDate(since.getDate() - 45);
  const sinceIso = since.toISOString().slice(0, 10);

  const [txnRes, journalRes, goalRes, debtRes, subRes, balRes, budgetRes] = await Promise.all([
    supabase.from("transactions").select("date, encrypted_data").eq("user_id", userId).gte("date", sinceIso),
    supabase.from("journal").select("date, encrypted_data").eq("user_id", userId).gte("date", sinceIso),
    supabase.from("goals").select("encrypted_data").eq("user_id", userId),
    supabase.from("debts").select("encrypted_data, due_date, is_closed").eq("user_id", userId).eq("is_closed", false),
    supabase.from("subscriptions").select("encrypted_data").eq("user_id", userId),
    supabase.from("account_balances").select("account, amount").eq("user_id", userId),
    supabase.from("budgets").select("encrypted_data").eq("user_id", userId),
  ]);

  const transactions: NudgeTxn[] = [];
  for (const row of txnRes.data ?? []) {
    try {
      const p = JSON.parse(row.encrypted_data);
      transactions.push({
        date: row.date,
        type: p.type === "in" ? "in" : "out",
        amount: Number(p.amount) || 0,
        source: String(p.source ?? ""),
        kind: p.type === "out" ? (kindOf(p) ?? "expense") : p.kind,
        isTransfer: !!p.transfer,
      });
    } catch { /* skip */ }
  }

  const journalDates: string[] = [];
  const reviewDates: string[] = [];
  for (const row of journalRes.data ?? []) {
    journalDates.push(row.date);
    try {
      const p = JSON.parse(row.encrypted_data);
      if (/weekly review/i.test(String(p.title ?? ""))) reviewDates.push(row.date);
    } catch { /* skip */ }
  }

  const current = weekKey();
  const goals: NudgeInput["goals"] = [];
  for (const row of goalRes.data ?? []) {
    try {
      const p = JSON.parse(row.encrypted_data);
      if (!p?.title) continue;
      if (p.achievedAt) continue;   // met — nothing left to chase
      const history: { week: string; done: boolean }[] = [
        ...(p.weeklyHistory ?? []),
        ...(p.weekly ? [p.weekly] : []),
      ];
      goals.push({
        title: String(p.title),
        weeklyDoneWeeks: history.filter((h) => h?.done).map((h) => h.week),
        hasMoveThisWeek: p.weekly?.week === current && !!String(p.weekly?.text ?? "").trim(),
        deadline: p.deadline,
      });
    } catch { /* skip */ }
  }

  const debts: NudgeInput["debts"] = [];
  for (const row of debtRes.data ?? []) {
    try {
      const p = JSON.parse(row.encrypted_data);
      debts.push({
        label: String(p.label ?? "Untitled"),
        counterparty: String(p.counterparty ?? "—"),
        remaining: (Number(p.total_amount) || 0) - (Number(p.paid_amount) || 0),
        dueDate: p.due_date || row.due_date || undefined,
        direction: String(p.direction ?? "owe"),
      });
    } catch { /* skip */ }
  }

  const subscriptions: NudgeInput["subscriptions"] = [];
  for (const row of subRes.data ?? []) {
    try {
      const p = JSON.parse(row.encrypted_data);
      if (!p?.name) continue;
      subscriptions.push({
        name: String(p.name),
        amount: Number(p.amount) || 0,
        nextBillingDate: String(p.nextBillingDate ?? ""),
      });
    } catch { /* skip */ }
  }

  const balances: Record<string, number> = { momo: 0, bank: 0, cash: 0 };
  for (const row of balRes.data ?? []) balances[row.account] = Number(row.amount) || 0;

  // Budget standing for the current month, from the same rules the UI uses.
  const now = new Date();
  const monthKey = now.toISOString().slice(0, 7);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysElapsed = now.getDate();

  const spentByCategory: Record<string, number> = {};
  for (const t of transactions) {
    if (t.isTransfer || t.type !== "out" || t.kind !== "expense") continue;
    if (!t.date.startsWith(monthKey)) continue;
    const key = t.source.trim().toLowerCase().replace(/\s+/g, " ");
    spentByCategory[key] = (spentByCategory[key] ?? 0) + t.amount;
  }

  const budgets: NudgeInput["budgets"] = [];
  for (const row of budgetRes.data ?? []) {
    try {
      const b = JSON.parse(row.encrypted_data);
      if (b?.recordType || !b?.category || !(Number(b.limit) > 0)) continue;
      const spent = spentByCategory[b.category] ?? 0;
      budgets.push({
        label: String(b.label ?? b.category),
        limit: Number(b.limit),
        spent,
        projected: daysElapsed > 0 ? (spent / daysElapsed) * daysInMonth : 0,
        daysLeft: Math.max(daysInMonth - daysElapsed, 0),
      });
    } catch { /* skip */ }
  }

  return { transactions, journalDates, reviewDates, goals, debts, subscriptions, balances, budgets };
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext, DragOverlay, PointerSensor, TouchSensor, useSensor, useSensors,
  closestCenter, useDroppable, type DragStartEvent, type DragOverEvent, type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext, useSortable, verticalListSortingStrategy, arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Sheet from "@/components/admin/Sheet";
import {
  BOARD_COLUMNS, PRIORITY_META, QUADRANT_META, quadrantOf, emptyCard,
  type BoardCard, type BoardCardPlain, type BoardStatus, type Priority, type Recurrence, type Quadrant,
} from "@/lib/types/board";
import { listCards, createCard, updateCard, deleteCard, persistOrder } from "@/lib/board/api";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";

type View = "board" | "schedule" | "matrix" | "week";
type Cols = Record<BoardStatus, BoardCard[]>;

const EMPTY_COLS: Cols = { backlog: [], todo: [], in_progress: [], done: [] };
// Local-date ISO (yyyy-mm-dd) — avoids the UTC off-by-one that toISOString() causes.
function localISO(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().split("T")[0];
}
const todayISO = () => localISO(new Date());

function groupByStatus(cards: BoardCard[]): Cols {
  const cols: Cols = { backlog: [], todo: [], in_progress: [], done: [] };
  for (const c of [...cards].sort((a, b) => a.position - b.position)) {
    (cols[c.status] ?? cols.backlog).push(c);
  }
  return cols;
}
function flatten(cols: Cols): BoardCard[] {
  return BOARD_COLUMNS.flatMap((col) => cols[col.status]);
}

// ─── Small card visual ────────────────────────────────────────────────────────
function CardFace({ card }: { card: BoardCard }) {
  const p = card.plain;
  const pr = PRIORITY_META[p.priority];
  return (
    <>
      <span className="board-card-accent" style={{ background: pr.color }} title={pr.label} />
      <div className="board-card-top">
        <span className="board-card-title">{p.title || "Untitled"}</span>
      </div>
      {(p.due_date || p.estimate_min || (p.pomodoros ?? 0) > 0 || p.scheduled_start) && (
        <div className="board-card-meta">
          {p.due_date && <span><i className="far fa-calendar" /> {p.due_date.slice(5)}</span>}
          {p.scheduled_start && <span><i className="far fa-clock" /> {p.scheduled_start}</span>}
          {!!p.estimate_min && <span><i className="fas fa-hourglass-half" /> {p.estimate_min}m</span>}
          {(p.pomodoros ?? 0) > 0 && <span style={{ color: "#ff453a" }}><i className="fas fa-stopwatch" /> {p.pomodoros}</span>}
          {p.recurrence && p.recurrence !== "none" && <span><i className="fas fa-repeat" /></span>}
        </div>
      )}
    </>
  );
}

// ─── Sortable card (kanban) ───────────────────────────────────────────────────
function SortableCard({ card, onOpen, onFocus }: { card: BoardCard; onOpen: (c: BoardCard) => void; onFocus: (c: BoardCard) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: card.id });
  return (
    <div
      ref={setNodeRef}
      className="board-card"
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }}
      {...attributes}
      {...listeners}
      onClick={() => onOpen(card)}
    >
      <button
        className="board-card-focus"
        title="Focus this task"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); onFocus(card); }}
      >
        <i className="fas fa-circle-play" />
      </button>
      <CardFace card={card} />
    </div>
  );
}

// ─── Column (droppable) ───────────────────────────────────────────────────────
function Column({ status, title, color, cards, onOpen, onFocus, onAdd }: {
  status: BoardStatus; title: string; color: string; cards: BoardCard[];
  onOpen: (c: BoardCard) => void; onFocus: (c: BoardCard) => void; onAdd: (s: BoardStatus) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div ref={setNodeRef} className="board-col" style={{ outline: isOver ? `2px solid ${color}` : "none" }}>
      <div className="board-col-head">
        <span className="board-col-title"><span className="board-col-dot" style={{ background: color }} />{title}</span>
        <span className="board-col-count">{cards.length}</span>
      </div>
      <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
        <div className="board-col-body">
          {cards.map((c) => <SortableCard key={c.id} card={c} onOpen={onOpen} onFocus={onFocus} />)}
          {cards.length === 0 && <div className="board-col-empty">Drop cards here</div>}
        </div>
      </SortableContext>
      <button className="board-col-add" onClick={() => onAdd(status)}><i className="fas fa-plus" /> Add card</button>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────
export default function BoardClient() {
  const [cols, setCols] = useState<Cols>(EMPTY_COLS);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>("board");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ card: BoardCard | null; status: BoardStatus } | null>(null);
  const [scheduleDate, setScheduleDate] = useState(todayISO());
  const [focus, setFocus] = useState<BoardCard | null>(null);
  // snapshot of last-persisted positions to diff against after a drag
  const savedRef = useRef<Map<string, { status: BoardStatus; position: number }>>(new Map());

  const allCards = useMemo(() => flatten(cols), [cols]);
  // mirror of the latest cols so post-drag persistence reads fresh state without
  // doing side effects inside a state updater
  const colsRef = useRef(cols);
  useEffect(() => { colsRef.current = cols; }, [cols]);

  const snapshot = useCallback((cards: BoardCard[]) => {
    const m = new Map<string, { status: BoardStatus; position: number }>();
    cards.forEach((c) => m.set(c.id, { status: c.status, position: c.position }));
    savedRef.current = m;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const cards = await listCards();
      setCols(groupByStatus(cards));
      snapshot(cards);
    } catch (err) {
      console.error("Failed to load board:", err);
    } finally {
      setLoading(false);
    }
  }, [snapshot]);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["board_cards"], load);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );

  const findContainer = useCallback((id: string): BoardStatus | null => {
    if (BOARD_COLUMNS.some((c) => c.status === id)) return id as BoardStatus;
    for (const col of BOARD_COLUMNS) if (cols[col.status].some((c) => c.id === id)) return col.status;
    return null;
  }, [cols]);

  function handleDragStart(e: DragStartEvent) { setActiveId(String(e.active.id)); }

  function handleDragOver(e: DragOverEvent) {
    const { active, over } = e;
    if (!over) return;
    const from = findContainer(String(active.id));
    const to = findContainer(String(over.id));
    if (!from || !to || from === to) return;
    setCols((prev) => {
      const fromItems = prev[from];
      const toItems = prev[to];
      const moving = fromItems.find((c) => c.id === active.id);
      if (!moving) return prev;
      const overIsColumn = BOARD_COLUMNS.some((c) => c.status === over.id);
      const overIndex = overIsColumn ? toItems.length : toItems.findIndex((c) => c.id === over.id);
      const insertAt = overIndex < 0 ? toItems.length : overIndex;
      return {
        ...prev,
        [from]: fromItems.filter((c) => c.id !== active.id),
        [to]: [...toItems.slice(0, insertAt), { ...moving, status: to }, ...toItems.slice(insertAt)],
      };
    });
  }

  async function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    setActiveId(null);
    if (over) {
      const container = findContainer(String(over.id)) ?? findContainer(String(active.id));
      if (container) {
        setCols((prev) => {
          const items = prev[container];
          const oldIndex = items.findIndex((c) => c.id === active.id);
          const newIndex = BOARD_COLUMNS.some((c) => c.status === over.id)
            ? items.length - 1
            : items.findIndex((c) => c.id === over.id);
          if (oldIndex >= 0 && newIndex >= 0 && oldIndex !== newIndex) {
            return { ...prev, [container]: arrayMove(items, oldIndex, newIndex) };
          }
          return prev;
        });
      }
    }
    // persist diffs on next tick (after state settles)
    setTimeout(persistPositions, 0);
  }

  const persistPositions = useCallback(() => {
    const prev = colsRef.current;
    const changed: { id: string; status: BoardStatus; position: number }[] = [];
    const next: Cols = { backlog: [], todo: [], in_progress: [], done: [] };
    for (const col of BOARD_COLUMNS) {
      prev[col.status].forEach((c, i) => {
        next[col.status].push({ ...c, status: col.status, position: i });
        const was = savedRef.current.get(c.id);
        if (!was || was.status !== col.status || was.position !== i) {
          changed.push({ id: c.id, status: col.status, position: i });
        }
      });
    }
    if (changed.length === 0) return;
    setCols(next);
    changed.forEach((c) => savedRef.current.set(c.id, { status: c.status, position: c.position }));
    persistOrder(changed).catch((err) => console.error("Persist order failed:", err));
  }, []);

  // ── CRUD ──────────────────────────────────────────────────────────────────
  async function saveCard(plain: BoardCardPlain) {
    if (!editing) return;
    try {
      if (editing.card) {
        await updateCard(editing.card.id, { plain });
        setCols((prev) => {
          const next = { ...prev };
          next[editing.card!.status] = prev[editing.card!.status].map((c) => c.id === editing.card!.id ? { ...c, plain } : c);
          return next;
        });
      } else {
        const status = editing.status;
        const position = cols[status].length;
        const created = await createCard(status, position, plain);
        setCols((prev) => ({ ...prev, [status]: [...prev[status], created] }));
        savedRef.current.set(created.id, { status, position });
      }
      setEditing(null);
    } catch (err) {
      console.error("Save card failed:", err);
      alert(`Could not save card: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function removeCard(card: BoardCard) {
    try {
      await deleteCard(card.id);
      setCols((prev) => ({ ...prev, [card.status]: prev[card.status].filter((c) => c.id !== card.id) }));
      savedRef.current.delete(card.id);
      if (focus?.id === card.id) setFocus(null);
      setEditing(null);
    } catch (err) {
      console.error("Delete card failed:", err);
      alert(`Could not delete card: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // update a card's plain in place (used by matrix toggle, pomodoro, complete)
  const patchCard = useCallback(async (card: BoardCard, partial: Partial<BoardCardPlain>) => {
    const plain = { ...card.plain, ...partial };
    setCols((prev) => ({ ...prev, [card.status]: prev[card.status].map((c) => c.id === card.id ? { ...c, plain } : c) }));
    if (focus?.id === card.id) setFocus({ ...card, plain });
    try { await updateCard(card.id, { plain }); } catch (err) { console.error("Patch failed:", err); }
  }, [focus]);

  const openNew = (status: BoardStatus) => setEditing({ card: null, status });

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Board</h1>
        <p className="admin-page-sub">Plan, prioritize and time-block your work.</p>
      </div>

      {/* View switcher */}
      <div className="board-toolbar">
        <div className="lg-segment" role="tablist">
          {([["board", "Board"], ["schedule", "Schedule"], ["matrix", "Matrix"], ["week", "Week"]] as [View, string][]).map(([v, label]) => (
            <button key={v} className={view === v ? "active" : ""} onClick={() => setView(v)}>{label}</button>
          ))}
        </div>
        {(view === "schedule") && (
          <input type="date" className="form-control" style={{ width: "auto" }} value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} />
        )}
      </div>

      {/* Focus / Pomodoro bar */}
      <Pomodoro focus={focus} onClear={() => setFocus(null)} onComplete={(c) => patchCard(c, { pomodoros: (c.plain.pomodoros ?? 0) + 1 })} />

      {loading ? (
        <div className="board-grid">
          {BOARD_COLUMNS.map((c) => <div key={c.status} className="skeleton" style={{ height: 360, borderRadius: 22, flex: 1, minWidth: 260 }} />)}
        </div>
      ) : view === "board" ? (
        <>
          {/* Desktop: drag-and-drop kanban */}
          <div className="board-desktop-only">
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd} autoScroll={{ threshold: { x: 0.15, y: 0.2 }, acceleration: 18 }}>
              <div className="board-grid">
                {BOARD_COLUMNS.map((col) => (
                  <Column key={col.status} status={col.status} title={col.title} color={col.color}
                    cards={cols[col.status]} onOpen={(c) => setEditing({ card: c, status: c.status })} onFocus={setFocus} onAdd={openNew} />
                ))}
              </div>
              <DragOverlay>
                {activeId ? (() => {
                  const c = allCards.find((x) => x.id === activeId);
                  return c ? <div className="board-card board-card--overlay"><CardFace card={c} /></div> : null;
                })() : null}
              </DragOverlay>
            </DndContext>
          </div>
          {/* Mobile: tap-based list */}
          <div className="board-mobile-only">
            <MobileListView
              cols={cols}
              onOpen={(c) => setEditing({ card: c, status: c.status })}
              onFocus={setFocus}
              onMove={async (card, to) => {
                const newPlain = { ...card.plain };
                setCols((prev) => {
                  const fromItems = prev[card.status].filter((c) => c.id !== card.id);
                  const toItems = [...prev[to], { ...card, status: to, position: prev[to].length }];
                  return { ...prev, [card.status]: fromItems, [to]: toItems };
                });
                try {
                  await updateCard(card.id, { status: to, position: cols[to].length, plain: newPlain });
                } catch (err) { console.error("Move failed:", err); }
              }}
              onAdd={openNew}
            />
          </div>
        </>
      ) : view === "schedule" ? (
        <ScheduleView cards={allCards} date={scheduleDate} onOpen={(c) => setEditing({ card: c, status: c.status })} onFocus={setFocus} />
      ) : view === "matrix" ? (
        <MatrixView cards={allCards} onOpen={(c) => setEditing({ card: c, status: c.status })} />
      ) : (
        <WeekView cards={allCards} onOpen={(c) => setEditing({ card: c, status: c.status })} />
      )}

      {/* FAB */}
      <button className="lg-fab" onClick={() => openNew("todo")} aria-label="Add card"><i className="fas fa-plus" /></button>

      {/* Add / edit sheet */}
      {editing && (
        <CardSheet
          key={editing.card?.id ?? "new"}
          initial={editing.card?.plain ?? emptyCard()}
          isEdit={!!editing.card}
          onClose={() => setEditing(null)}
          onSave={saveCard}
          onDelete={editing.card ? () => removeCard(editing.card!) : undefined}
        />
      )}
    </div>
  );
}

// ─── Pomodoro focus timer ─────────────────────────────────────────────────────
const FOCUS_SECONDS = 25 * 60;
function Pomodoro({ focus, onClear, onComplete }: { focus: BoardCard | null; onClear: () => void; onComplete: (c: BoardCard) => void }) {
  const [remaining, setRemaining] = useState(FOCUS_SECONDS);
  const [running, setRunning] = useState(false);

  useEffect(() => { setRemaining(FOCUS_SECONDS); setRunning(false); }, [focus?.id]);

  // tick once per second while running (pure updater)
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setRemaining((r) => Math.max(0, r - 1)), 1000);
    return () => clearInterval(t);
  }, [running]);

  // handle completion as a side effect (not inside a state updater)
  useEffect(() => {
    if (running && remaining === 0) {
      setRunning(false);
      setRemaining(FOCUS_SECONDS);
      if (focus) onComplete(focus);
    }
  }, [running, remaining, focus, onComplete]);

  if (!focus) return null;
  const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
  const ss = String(remaining % 60).padStart(2, "0");
  const pct = ((FOCUS_SECONDS - remaining) / FOCUS_SECONDS) * 100;

  return (
    <div className="board-pomodoro">
      <div className="board-pomodoro-prog" style={{ width: `${pct}%` }} />
      <i className="fas fa-stopwatch" style={{ color: "#ff453a" }} />
      <span className="board-pomodoro-title">{focus.plain.title || "Focus"}</span>
      <span className="board-pomodoro-time">{mm}:{ss}</span>
      <button className="btn btn-primary" style={{ padding: "0.35rem 0.9rem" }} onClick={() => setRunning((r) => !r)}>
        <i className={`fas fa-${running ? "pause" : "play"}`} />
      </button>
      <button className="btn btn-outline" style={{ padding: "0.35rem 0.7rem" }} onClick={() => { setRemaining(FOCUS_SECONDS); setRunning(false); }} title="Reset"><i className="fas fa-rotate-left" /></button>
      <button className="btn btn-outline" style={{ padding: "0.35rem 0.7rem" }} onClick={onClear} title="Stop focus"><i className="fas fa-xmark" /></button>
    </div>
  );
}

// ─── Schedule (time-blocking) ─────────────────────────────────────────────────
const HOURS = Array.from({ length: 18 }, (_, i) => i + 6); // 06:00 → 23:00
function ScheduleView({ cards, date, onOpen, onFocus }: { cards: BoardCard[]; date: string; onOpen: (c: BoardCard) => void; onFocus: (c: BoardCard) => void }) {
  const dayCards = cards.filter((c) => c.plain.scheduled_date === date && c.plain.scheduled_start);
  const unscheduled = cards.filter((c) => c.status !== "done" && (!c.plain.scheduled_date || c.plain.scheduled_date === date) && !c.plain.scheduled_start);
  return (
    <div className="board-schedule">
      <div className="lg-list board-timeline">
        {HOURS.map((h) => {
          const label = `${String(h).padStart(2, "0")}:00`;
          const slotCards = dayCards.filter((c) => Number(c.plain.scheduled_start!.split(":")[0]) === h);
          return (
            <div key={h} className="board-timeslot">
              <div className="board-timeslot-h">{label}</div>
              <div className="board-timeslot-body">
                {slotCards.map((c) => (
                  <div key={c.id} className="board-block" onClick={() => onOpen(c)} style={{ borderLeftColor: PRIORITY_META[c.plain.priority].color }}>
                    <span>{c.plain.scheduled_start} · {c.plain.title}</span>
                    <button className="board-block-focus" onClick={(e) => { e.stopPropagation(); onFocus(c); }}><i className="fas fa-circle-play" /></button>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="board-unscheduled">
        <p className="card-section-label">Unscheduled</p>
        {unscheduled.length === 0 && <p style={{ color: "var(--lg-muted)", fontSize: "0.85rem" }}>Everything is scheduled. 🎉</p>}
        {unscheduled.map((c) => (
          <div key={c.id} className="board-card" onClick={() => onOpen(c)} style={{ cursor: "pointer" }}><CardFace card={c} /></div>
        ))}
      </div>
    </div>
  );
}

// ─── Eisenhower matrix ────────────────────────────────────────────────────────
function MatrixView({ cards, onOpen }: { cards: BoardCard[]; onOpen: (c: BoardCard) => void }) {
  const quads: Quadrant[] = ["do", "schedule", "delegate", "eliminate"];
  const active = cards.filter((c) => c.status !== "done");
  return (
    <div className="board-matrix">
      {quads.map((q) => {
        const meta = QUADRANT_META[q];
        const list = active.filter((c) => quadrantOf(c.plain) === q);
        return (
          <div key={q} className="board-quad" style={{ borderTopColor: meta.color }}>
            <div className="board-quad-head">
              <span className="board-quad-title" style={{ color: meta.color }}>{meta.title}</span>
              <span className="board-quad-sub">{meta.subtitle}</span>
            </div>
            <div className="board-quad-body">
              {list.map((c) => (
                <div key={c.id} className="board-card" onClick={() => onOpen(c)} style={{ cursor: "pointer" }}><CardFace card={c} /></div>
              ))}
              {list.length === 0 && <div className="board-col-empty">—</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Week view ────────────────────────────────────────────────────────────────
function startOfWeek(d: Date): Date {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7; // Monday-start
  x.setDate(x.getDate() - day);
  x.setHours(0, 0, 0, 0);
  return x;
}
function WeekView({ cards, onOpen }: { cards: BoardCard[]; onOpen: (c: BoardCard) => void }) {
  const [offset, setOffset] = useState(0);
  const base = startOfWeek(new Date());
  base.setDate(base.getDate() + offset * 7);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base); d.setDate(base.getDate() + i); return d;
  });
  const today = todayISO();
  return (
    <div>
      <div className="board-week-nav">
        <button className="btn btn-outline" onClick={() => setOffset((o) => o - 1)}><i className="fas fa-chevron-left" /></button>
        <span>{base.toLocaleDateString(undefined, { month: "long", day: "numeric" })} – {days[6].toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
        <button className="btn btn-outline" onClick={() => setOffset((o) => o + 1)}><i className="fas fa-chevron-right" /></button>
        {offset !== 0 && <button className="btn btn-outline" onClick={() => setOffset(0)}>Today</button>}
      </div>
      <div className="board-grid">
        {days.map((d) => {
          const iso = localISO(d);
          const list = cards.filter((c) => c.plain.scheduled_date === iso || c.plain.due_date === iso);
          return (
            <div key={iso} className="board-col" style={{ outline: iso === today ? "2px solid var(--lg-tint)" : "none" }}>
              <div className="board-col-head">
                <span className="board-col-title">{d.toLocaleDateString(undefined, { weekday: "short" })} {d.getDate()}</span>
                <span className="board-col-count">{list.length}</span>
              </div>
              <div className="board-col-body">
                {list.map((c) => (
                  <div key={c.id} className="board-card" onClick={() => onOpen(c)} style={{ cursor: "pointer" }}><CardFace card={c} /></div>
                ))}
                {list.length === 0 && <div className="board-col-empty">—</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Mobile list view (no drag-and-drop) ──────────────────────────────────────
const STATUS_ORDER: BoardStatus[] = ["backlog", "todo", "in_progress", "done"];

function MobileListView({ cols, onOpen, onFocus, onMove, onAdd }: {
  cols: Cols;
  onOpen: (c: BoardCard) => void;
  onFocus: (c: BoardCard) => void;
  onMove: (card: BoardCard, to: BoardStatus) => void;
  onAdd: (s: BoardStatus) => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<BoardStatus, boolean>>({ backlog: true, todo: false, in_progress: false, done: true });

  const toggle = (s: BoardStatus) => setCollapsed((p) => ({ ...p, [s]: !p[s] }));

  return (
    <div className="board-mobile-list">
      {BOARD_COLUMNS.map((col) => {
        const cards = cols[col.status];
        const isCollapsed = collapsed[col.status];
        const idx = STATUS_ORDER.indexOf(col.status);
        const prevStatus = idx > 0 ? STATUS_ORDER[idx - 1] : null;
        const nextStatus = idx < STATUS_ORDER.length - 1 ? STATUS_ORDER[idx + 1] : null;

        return (
          <div key={col.status} className="board-mobile-group">
            <button
              className="board-mobile-group-head"
              onClick={() => toggle(col.status)}
            >
              <span className="board-mobile-group-dot" style={{ background: col.color }} />
              <span className="board-mobile-group-title">{col.title}</span>
              <span className="board-mobile-group-count">{cards.length}</span>
              <i className={`fas fa-chevron-${isCollapsed ? "down" : "up"}`} style={{ marginLeft: "auto", fontSize: "0.7rem", color: "var(--lg-muted)" }} />
            </button>

            {!isCollapsed && (
              <div className="board-mobile-group-body">
                {cards.map((c) => {
                  const pr = PRIORITY_META[c.plain.priority];
                  return (
                    <div key={c.id} className="board-mobile-card">
                      <div className="board-mobile-card-accent" style={{ background: pr.color }} />
                      <div className="board-mobile-card-content" onClick={() => onOpen(c)}>
                        <span className="board-mobile-card-title">{c.plain.title || "Untitled"}</span>
                        {(c.plain.due_date || c.plain.scheduled_start || c.plain.estimate_min) && (
                          <div className="board-card-meta">
                            {c.plain.due_date && <span><i className="far fa-calendar" /> {c.plain.due_date.slice(5)}</span>}
                            {c.plain.scheduled_start && <span><i className="far fa-clock" /> {c.plain.scheduled_start}</span>}
                            {!!c.plain.estimate_min && <span><i className="fas fa-hourglass-half" /> {c.plain.estimate_min}m</span>}
                          </div>
                        )}
                      </div>
                      <div className="board-mobile-card-actions">
                        {prevStatus && (
                          <button
                            className="board-mobile-move"
                            onClick={() => onMove(c, prevStatus)}
                            title={`Move to ${BOARD_COLUMNS.find((x) => x.status === prevStatus)?.title}`}
                          >
                            <i className="fas fa-chevron-left" />
                          </button>
                        )}
                        <button
                          className="board-mobile-focus"
                          onClick={() => onFocus(c)}
                          title="Focus this task"
                        >
                          <i className="fas fa-circle-play" />
                        </button>
                        {nextStatus && (
                          <button
                            className="board-mobile-move"
                            onClick={() => onMove(c, nextStatus)}
                            title={`Move to ${BOARD_COLUMNS.find((x) => x.status === nextStatus)?.title}`}
                          >
                            <i className="fas fa-chevron-right" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {cards.length === 0 && (
                  <div className="board-col-empty" style={{ margin: "0.25rem 0" }}>No cards</div>
                )}
                <button className="board-mobile-add" onClick={() => onAdd(col.status)}>
                  <i className="fas fa-plus" /> Add card
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Card add / edit sheet ────────────────────────────────────────────────────
function CardSheet({ initial, isEdit, onClose, onSave, onDelete }: {
  initial: BoardCardPlain; isEdit: boolean; onClose: () => void;
  onSave: (p: BoardCardPlain) => void; onDelete?: () => void;
}) {
  const [f, setF] = useState<BoardCardPlain>({ ...initial });
  const set = <K extends keyof BoardCardPlain>(k: K, v: BoardCardPlain[K]) => setF((p) => ({ ...p, [k]: v }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.title.trim()) return;
    onSave({ ...f, title: f.title.trim() });
  }

  return (
    <Sheet open onClose={onClose} title={isEdit ? "Edit Card" : "New Card"}>
      <form onSubmit={submit} style={{ display: "grid", gridTemplateColumns: "1fr", gap: "0.85rem" }}>
        <input className="form-control" placeholder="Title" value={f.title} onChange={(e) => set("title", e.target.value)} autoFocus required />
        <textarea className="form-control" placeholder="Notes (optional)" style={{ minHeight: 80, resize: "vertical" }} value={f.notes ?? ""} onChange={(e) => set("notes", e.target.value)} />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.85rem" }}>
          <label className="board-field"><span>Priority</span>
            <select className="form-control" value={f.priority} onChange={(e) => set("priority", e.target.value as Priority)}>
              <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
            </select>
          </label>
          <label className="board-field"><span>Estimate (min)</span>
            <input type="number" min="0" step="5" className="form-control" value={f.estimate_min ?? ""} onChange={(e) => set("estimate_min", e.target.value === "" ? undefined : Number(e.target.value))} />
          </label>
          <label className="board-field"><span>Due date</span>
            <input type="date" className="form-control" value={f.due_date ?? ""} onChange={(e) => set("due_date", e.target.value || undefined)} />
          </label>
          <label className="board-field"><span>Recurrence</span>
            <select className="form-control" value={f.recurrence ?? "none"} onChange={(e) => set("recurrence", e.target.value as Recurrence)}>
              <option value="none">None</option><option value="daily">Daily</option><option value="weekdays">Weekdays</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
            </select>
          </label>
          <label className="board-field"><span>Schedule date</span>
            <input type="date" className="form-control" value={f.scheduled_date ?? ""} onChange={(e) => set("scheduled_date", e.target.value || undefined)} />
          </label>
          <label className="board-field"><span>Start time</span>
            <input type="time" className="form-control" value={f.scheduled_start ?? ""} onChange={(e) => set("scheduled_start", e.target.value || undefined)} />
          </label>
          <label className="board-field"><span>Remind me</span>
            <select className="form-control" value={f.remind_offset_min ?? 0} onChange={(e) => set("remind_offset_min", Number(e.target.value))} disabled={!f.scheduled_start}>
              <option value={0}>At start time</option>
              <option value={5}>5 min before</option>
              <option value={10}>10 min before</option>
              <option value={15}>15 min before</option>
              <option value={30}>30 min before</option>
              <option value={60}>1 hour before</option>
            </select>
          </label>
        </div>
        <div style={{ display: "flex", gap: "1.25rem", padding: "0.25rem 0" }}>
          <label className="board-check"><input type="checkbox" checked={!!f.important} onChange={(e) => set("important", e.target.checked)} /> Important</label>
          <label className="board-check"><input type="checkbox" checked={!!f.urgent} onChange={(e) => set("urgent", e.target.checked)} /> Urgent</label>
        </div>
        <div style={{ display: "flex", gap: "0.75rem", marginTop: "0.25rem" }}>
          <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>{isEdit ? "Save Card" : "Add Card"}</button>
          {isEdit && onDelete && (
            <button type="button" className="btn btn-outline" style={{ color: "#ff453a", borderColor: "rgba(255,69,58,0.4)" }} onClick={onDelete}><i className="fas fa-trash-can" /></button>
          )}
        </div>
      </form>
    </Sheet>
  );
}

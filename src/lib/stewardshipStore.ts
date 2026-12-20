import { localList, create as dbCreate, update as dbUpdate, remove as dbRemove } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import {
  DEFAULT_STEWARDSHIP_PLAN,
  type StewardshipPlan,
  type CoolingOffItem,
  type CountTheCostDecision,
} from "@/lib/stewardship";

/**
 * Local-first persistence for the Stewardship & Budgeting system.
 *
 * Stored as polymorphic JSON payloads inside the existing synced `budgets`
 * table using `recordType` discriminators (`stewardship_plan`, `cooling_off`,
 * `decision`). All existing budget-cap readers ignore rows with `recordType`,
 * so this works offline and syncs across devices with zero schema changes.
 */

interface RawRow {
  id: string;
  encrypted_data: string;
  created_at?: string;
}

const PLAN_RECORD = "stewardship_plan";
const COOLING_RECORD = "cooling_off";
const DECISION_RECORD = "decision";

export interface LoadedStewardshipData {
  planId: string | null;
  plan: StewardshipPlan;
  coolingOff: CoolingOffItem[];
  decisions: CountTheCostDecision[];
}

export async function loadStewardshipData(): Promise<LoadedStewardshipData> {
  await ensurePulled("budgets");
  const rows = await localList<RawRow>("budgets");

  let planId: string | null = null;
  let plan: StewardshipPlan = { ...DEFAULT_STEWARDSHIP_PLAN };
  const coolingOff: CoolingOffItem[] = [];
  const decisions: CountTheCostDecision[] = [];

  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.encrypted_data) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object") continue;

      if (parsed.recordType === PLAN_RECORD) {
        planId = row.id;
        const { recordType: _rt, ...rest } = parsed;
        void _rt;
        plan = { ...DEFAULT_STEWARDSHIP_PLAN, ...(rest as Partial<StewardshipPlan>) };
      } else if (parsed.recordType === COOLING_RECORD) {
        coolingOff.push({
          id: row.id,
          title: String(parsed.title ?? ""),
          amount: Number(parsed.amount) || 0,
          rule: parsed.rule === "7d" ? "7d" : "48h",
          createdAt: String(parsed.createdAt ?? row.created_at ?? new Date().toISOString()),
          unlockAt: String(parsed.unlockAt ?? new Date().toISOString()),
          status:
            parsed.status === "bought" || parsed.status === "skipped"
              ? parsed.status
              : "waiting",
          note: parsed.note ? String(parsed.note) : undefined,
        });
      } else if (parsed.recordType === DECISION_RECORD) {
        const rawChecks = (parsed.checks ?? {}) as Record<string, unknown>;
        const rawCounselors = Array.isArray(parsed.counselors) ? parsed.counselors : ["", ""];
        decisions.push({
          id: row.id,
          title: String(parsed.title ?? ""),
          amount: Number(parsed.amount) || 0,
          recurringMonthly: parsed.recurringMonthly ? Number(parsed.recurringMonthly) : undefined,
          counselors: [String(rawCounselors[0] ?? ""), String(rawCounselors[1] ?? "")],
          checks: {
            countedFullCost: !!rawChecks.countedFullCost,
            within50PctFixed: !!rawChecks.within50PctFixed,
            zeroCosign: !!rawChecks.zeroCosign,
            separateFromGranary: !!rawChecks.separateFromGranary,
            twoCounselorsConsulted: !!rawChecks.twoCounselorsConsulted,
            alignedWithStewardship: !!rawChecks.alignedWithStewardship,
          },
          status:
            parsed.status === "approved" || parsed.status === "declined"
              ? parsed.status
              : "reviewing",
          createdAt: String(parsed.createdAt ?? row.created_at ?? new Date().toISOString()),
          note: parsed.note ? String(parsed.note) : undefined,
        });
      }
    } catch {
      // skip unreadable rows
    }
  }

  coolingOff.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  decisions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return { planId, plan, coolingOff, decisions };
}

export async function saveStewardshipPlan(
  planId: string | null,
  plan: StewardshipPlan
): Promise<string> {
  const payload = JSON.stringify({ recordType: PLAN_RECORD, ...plan });
  if (planId) {
    await dbUpdate("budgets", planId, { encrypted_data: payload });
    return planId;
  }
  const created = await dbCreate("budgets", { encrypted_data: payload });
  return created.id;
}

export async function addCoolingOffItem(
  item: Omit<CoolingOffItem, "id">
): Promise<string> {
  const created = await dbCreate("budgets", {
    encrypted_data: JSON.stringify({ recordType: COOLING_RECORD, ...item }),
  });
  return created.id;
}

export async function updateCoolingOffItem(item: CoolingOffItem): Promise<void> {
  const { id, ...rest } = item;
  await dbUpdate("budgets", id, {
    encrypted_data: JSON.stringify({ recordType: COOLING_RECORD, ...rest }),
  });
}

export async function removeStewardshipRecord(id: string): Promise<void> {
  await dbRemove("budgets", id);
}

export async function addDecisionRecord(
  decision: Omit<CountTheCostDecision, "id">
): Promise<string> {
  const created = await dbCreate("budgets", {
    encrypted_data: JSON.stringify({ recordType: DECISION_RECORD, ...decision }),
  });
  return created.id;
}

export async function updateDecisionRecord(decision: CountTheCostDecision): Promise<void> {
  const { id, ...rest } = decision;
  await dbUpdate("budgets", id, {
    encrypted_data: JSON.stringify({ recordType: DECISION_RECORD, ...rest }),
  });
}

/**
 * A fixed spending taxonomy.
 *
 * `source` stays free text — it is the payee or description ("Foster data",
 * "food with babe"). `category` is chosen from this list. Separating them is
 * what makes analysis possible: without it "food", "food and stuff" and "food
 * with babe" are three unrelated things, and no budget or trend can span them.
 *
 * Keep this list short. A taxonomy nobody can hold in their head gets filled in
 * at random, and random categories are worse than none.
 */

export type BudgetBucket = "fixed" | "flexible" | "giving";

export interface CategoryDef {
  id: string;
  label: string;
  icon: string;
  color: string;
  /** Fixed essentials (<=50% cap), flexible living (<=20% cap), or giving (10% baseline). */
  bucket: BudgetBucket;
  /** Substrings that imply this category, for suggesting on existing rows. */
  hints: string[];
}

export const CATEGORIES: CategoryDef[] = [
  {
    id: "food", label: "Food & Drink", icon: "fas fa-utensils", color: "#f97316",
    bucket: "fixed",
    hints: ["food", "chop", "lunch", "breakfast", "dinner", "snack", "eat", "restaurant", "waakye", "banku", "jollof", "drink", "water"],
  },
  {
    id: "transport", label: "Transport", icon: "fas fa-bus", color: "#06b6d4",
    bucket: "fixed",
    hints: ["transport", "trotro", "uber", "bolt", "taxi", "fare", "fuel", "petrol", "bus", "travel"],
  },
  {
    id: "housing", label: "Rent & Utilities", icon: "fas fa-house", color: "#8b5cf6",
    bucket: "fixed",
    hints: ["rent", "ecg", "electricity", "light bill", "water bill", "gas", "utility", "landlord"],
  },
  {
    id: "connectivity", label: "Data & Airtime", icon: "fas fa-wifi", color: "#3b82f6",
    bucket: "fixed",
    hints: ["data", "bundle", "airtime", "mtn", "vodafone", "telecel", "at ", "credit", "wifi", "internet"],
  },
  {
    id: "education", label: "Education", icon: "fas fa-graduation-cap", color: "#0ea5e9",
    bucket: "fixed",
    hints: ["school", "fees", "tuition", "book", "exam", "course", "clerk", "hostel", "printing", "handout"],
  },
  {
    id: "health", label: "Health", icon: "fas fa-kit-medical", color: "#ef4444",
    bucket: "fixed",
    hints: ["health", "hospital", "drug", "medicine", "pharmacy", "clinic", "mri", "scan", "lab", "insurance"],
  },
  {
    id: "giving", label: "Giving & Tithe", icon: "fas fa-hand-holding-heart", color: "#10b981",
    bucket: "giving",
    hints: ["giving", "tithe", "offering", "sowing", "church", "seed", "donation", "contribution", "bishop"],
  },
  {
    id: "people", label: "Family & Friends", icon: "fas fa-users", color: "#ec4899",
    bucket: "flexible",
    hints: ["mum", "mom", "dad", "sister", "brother", "family", "gift", "babe", "friend"],
  },
  {
    id: "shopping", label: "Shopping", icon: "fas fa-bag-shopping", color: "#a855f7",
    bucket: "flexible",
    hints: ["temu", "shop", "clothes", "shoe", "kettle", "phone", "laptop", "gadget", "order", "oraimo"],
  },
  {
    id: "subscriptions", label: "Subscriptions", icon: "fas fa-rotate", color: "#6366f1",
    bucket: "flexible",
    hints: ["claude", "netflix", "spotify", "subscription", "pro", "chatgpt", "canva", "youtube", "plan"],
  },
  {
    id: "personal", label: "Personal Care", icon: "fas fa-scissors", color: "#f59e0b",
    bucket: "flexible",
    hints: ["barber", "haircut", "salon", "soap", "omo", "toiletries", "laundry", "grooming"],
  },
  {
    id: "fees", label: "Fees & Charges", icon: "fas fa-receipt", color: "#64748b",
    bucket: "fixed",
    hints: ["fee", "charge", "levy", "commission", "e-levy", "withdrawal charge", "bank charge"],
  },
  {
    id: "other", label: "Other", icon: "fas fa-ellipsis", color: "#94a3b8",
    bucket: "flexible",
    hints: [],
  },
];

export const CATEGORY_BY_ID: Record<string, CategoryDef> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c])
);

export const DEFAULT_CATEGORY = "other";

export function categoryBucket(id: string | undefined): BudgetBucket {
  return CATEGORY_BY_ID[id ?? ""]?.bucket ?? "flexible";
}

export function categoryLabel(id: string | undefined): string {
  return CATEGORY_BY_ID[id ?? ""]?.label ?? "Uncategorised";
}

export function categoryColor(id: string | undefined): string {
  return CATEGORY_BY_ID[id ?? ""]?.color ?? "#94a3b8";
}

/**
 * Best-guess category from free text, for suggesting on rows logged before
 * categories existed. Deliberately returns null rather than guessing "other" —
 * a wrong category is worse than an obvious gap.
 */
export function guessCategory(source: string, note?: string): string | null {
  const hay = `${source ?? ""} ${note ?? ""}`.toLowerCase();
  if (!hay.trim()) return null;

  let best: { id: string; score: number } | null = null;
  for (const category of CATEGORIES) {
    for (const hint of category.hints) {
      if (!hay.includes(hint)) continue;
      // Longer hints are more specific, so they win ties.
      const score = hint.length;
      if (!best || score > best.score) best = { id: category.id, score };
    }
  }
  return best?.id ?? null;
}

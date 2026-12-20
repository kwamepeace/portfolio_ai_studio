import type { Metadata } from "next";
import DebtsClient from "./DebtsClient";

export const metadata: Metadata = { title: "Debts" };
export const dynamic = "force-dynamic";

export default function DebtsPage() {
  return <DebtsClient />;
}

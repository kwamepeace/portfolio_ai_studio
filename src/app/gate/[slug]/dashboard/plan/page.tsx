import type { Metadata } from "next";
import PlanClient from "./PlanClient";

export const metadata: Metadata = { title: "Budget & Plan" };
export const dynamic = "force-dynamic";

export default function PlanPage() {
  return <PlanClient />;
}

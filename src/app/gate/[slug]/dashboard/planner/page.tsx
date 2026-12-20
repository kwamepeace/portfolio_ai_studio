import type { Metadata } from "next";
import PlannerClient from "./PlannerClient";

export const metadata: Metadata = { title: "Planner" };
export const dynamic = "force-dynamic";

export default function PlannerPage() {
  return <PlannerClient />;
}

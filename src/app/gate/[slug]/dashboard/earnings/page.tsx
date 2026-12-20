import type { Metadata } from "next";
import EarningsClient from "./EarningsClient";

export const metadata: Metadata = { title: "Earnings" };
export const dynamic = "force-dynamic";

export default function EarningsPage() {
  return <EarningsClient />;
}

import type { Metadata } from "next";
import InvestmentsClient from "./InvestmentsClient";

export const metadata: Metadata = { title: "Investments" };
export const dynamic = "force-dynamic";

export default function InvestmentsPage() {
  return <InvestmentsClient />;
}

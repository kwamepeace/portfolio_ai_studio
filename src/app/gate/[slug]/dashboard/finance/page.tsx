import type { Metadata } from "next";
import FinanceClient from "./FinanceClient";

export const metadata: Metadata = { title: "Wallet" };
export const dynamic = "force-dynamic";

export default function FinancePage() {
  return <FinanceClient />;
}

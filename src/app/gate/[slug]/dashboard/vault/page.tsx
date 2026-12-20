import type { Metadata } from "next";
import VaultClient from "./VaultClient";

export const metadata: Metadata = { title: "Vault" };
export const dynamic = "force-dynamic";

export default function VaultPage() {
  return <VaultClient />;
}

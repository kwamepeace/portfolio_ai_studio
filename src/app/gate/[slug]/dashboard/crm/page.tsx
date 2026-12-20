import type { Metadata } from "next";
import CrmClient from "./CrmClient";

export const metadata: Metadata = { title: "Contacts" };
export const dynamic = "force-dynamic";

export default function CrmPage() {
  return <CrmClient />;
}

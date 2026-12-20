import type { Metadata } from "next";
import JournalClient from "./JournalClient";

export const metadata: Metadata = { title: "Journal" };
export const dynamic = "force-dynamic";

export default function JournalPage() {
  return <JournalClient />;
}

import type { Metadata } from "next";
import AssistantClient from "./AssistantClient";

export const metadata: Metadata = { title: "Ask AI" };
export const dynamic = "force-dynamic";

export default function AssistantPage() {
  return <AssistantClient />;
}

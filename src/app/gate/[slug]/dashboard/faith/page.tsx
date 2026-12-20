import type { Metadata } from "next";
import FaithClient from "./FaithClient";

export const metadata: Metadata = { title: "Faith" };
export const dynamic = "force-dynamic";

export default function FaithPage() {
  return <FaithClient />;
}

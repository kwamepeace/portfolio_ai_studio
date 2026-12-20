import type { Metadata } from "next";
import BoardClient from "./BoardClient";

export const metadata: Metadata = { title: "Board" };
export const dynamic = "force-dynamic";

export default function BoardPage() {
  return <BoardClient />;
}

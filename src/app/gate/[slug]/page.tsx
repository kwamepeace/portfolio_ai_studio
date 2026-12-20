import { notFound } from "next/navigation";
import type { Metadata } from "next";
import GateLoginClient from "./GateLoginClient";

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ next?: string }>;
}

export default async function GatePage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { next } = await searchParams;

  // Server-side slug validation — never expose GATE_SLUG to client
  const gateSlug = process.env.GATE_SLUG;
  if (!gateSlug || slug !== gateSlug) {
    notFound();
  }

  // Only an in-app path may follow sign-in; "//host" or "https://…" would
  // send you to another site straight after you entered your password.
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : null;
  const redirectTo = safeNext ?? `/gate/${slug}/dashboard`;

  return <GateLoginClient slug={slug} redirectTo={redirectTo} />;
}

// Do not generate static params — this page must always be dynamic
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { absolute: "Life OS" }, robots: { index: false, follow: false } };

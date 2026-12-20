import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Metadata, Viewport } from "next";

import "./lifeos.css";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  return {
    // Slug-scoped manifest so installing from the dashboard opens the Life OS
    // app directly to the dashboard, not the public site.
    manifest: `/gate/${slug}/dashboard/manifest.webmanifest`,
  };
}

// Status bar follows the theme; draw under the notch for the native app shell.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f5fa" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0e19" },
  ],
  viewportFit: "cover",
};
import AdminSidebar from "./AdminSidebar";
import AdminHeader from "./AdminHeader";
import MobileBottomNav from "./MobileBottomNav";
import PwaRegister from "@/components/admin/PwaRegister";
import SyncBridge from "@/components/admin/SyncBridge";

// Runs before first paint: applies a forced theme, so a dark-mode user never
// sees a light flash.
const THEME_BOOT = `try{var s=document.currentScript.parentElement,t=localStorage.getItem("admin-theme");if(t==="light"||t==="dark")s.setAttribute("data-theme",t)}catch(e){}`;

interface Props {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}

export default async function AdminLayout({ children, params }: Props) {
  const { slug } = await params;

  // Server-side double-check slug
  const gateSlug = process.env.GATE_SLUG;
  if (!gateSlug || slug !== gateSlug) {
    notFound();
  }

  // Verify auth
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/gate/${slug}?next=/gate/${slug}/dashboard`);
  }

  return (
    // The script applies a forced theme before first paint, so a dark-mode
    // user never sees a light flash; it adds data-theme, hence the suppression.
    <div className="admin-shell" suppressHydrationWarning>
      <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      <PwaRegister />
      <SyncBridge />
      <div className="glass-orb-1" />
      <div className="glass-orb-2" />
      <AdminSidebar slug={slug} />
      <div className="admin-main-wrapper">
        <AdminHeader slug={slug} userEmail={user.email || "user@example.com"} />
        <main className="admin-main">{children}</main>
        <MobileBottomNav slug={slug} />
      </div>
    </div>
  );
}

export const dynamic = "force-dynamic";

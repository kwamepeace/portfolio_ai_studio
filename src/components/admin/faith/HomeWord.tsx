"use client";

import { useFaith } from "@/lib/faith/store";
import DailyWordCard from "./DailyWordCard";

/** The Daily Word on Home, in your chosen translation, linking to the devotion. */
export default function HomeWord({ href }: { href: string }) {
  const { settings, saveSettings } = useFaith();
  return <DailyWordCard translation={settings.translation} onTranslation={(t) => saveSettings({ translation: t })} href={href} />;
}

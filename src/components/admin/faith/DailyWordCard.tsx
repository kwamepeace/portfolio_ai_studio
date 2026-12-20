"use client";

import { useEffect, useState } from "react";
import { formatRef, loadBooks, loadPassage, TRANSLATIONS, type Translation } from "@/lib/faith/bible";
import { wordFor } from "@/lib/faith/daily";

interface Props {
  translation: Translation;
  onTranslation?: (t: Translation) => void;
  /** Home shows a short card that links through to the full devotion. */
  href?: string;
}

/** The verse of the day, in the reader's chosen translation. */
export default function DailyWordCard({ translation, onTranslation, href }: Props) {
  const word = wordFor(new Date());
  const [verses, setVerses] = useState<[number, string][] | null>(null);
  const [ref, setRef] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let live = true;
    setError(false);
    Promise.all([loadBooks(), loadPassage(translation, word.ref)])
      .then(([books, v]) => {
        if (!live) return;
        setVerses(v);
        setRef(formatRef(word.ref, books));
      })
      .catch(() => live && setError(true));
    return () => { live = false; };
  }, [translation, word.ref]);

  const text = verses?.map(([, t]) => t).join(" ") ?? "";
  const label = TRANSLATIONS.find((t) => t.id === translation)?.label ?? "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(`"${text}" — ${ref} (${label})`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked; nothing to do */ }
  }

  return (
    <section className="os-word">
      <div className="os-word-top">
        <span className="os-hero-chip"><i className="fas fa-dove" />Daily Word · {word.theme}</span>
        {onTranslation ? (
          <div className="os-word-tr" role="tablist" aria-label="Translation">
            {TRANSLATIONS.map((t) => (
              <button key={t.id} type="button" className={t.id === translation ? "active" : undefined} onClick={() => onTranslation(t.id)} title={t.long}>
                {t.label}
              </button>
            ))}
          </div>
        ) : (
          <span className="os-word-label">{label}</span>
        )}
      </div>

      <blockquote className="os-word-text">
        {error ? "Couldn't open today's verse — check your connection once, and it will be saved for offline." : verses ? text : <span className="os-word-skel" />}
      </blockquote>

      <div className="os-word-foot">
        <cite>{ref}</cite>
        <div style={{ display: "flex", gap: ".4rem" }}>
          {verses && (
            <button type="button" className="os-word-btn" onClick={copy} aria-label="Copy verse">
              <i className={`fas fa-${copied ? "check" : "copy"}`} />
            </button>
          )}
          {href && (
            <a className="os-word-btn wide" href={href}>Devotion <i className="fas fa-arrow-right" /></a>
          )}
        </div>
      </div>
    </section>
  );
}

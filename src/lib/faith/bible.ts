/**
 * The bundled Bible (public/bible, built by scripts/build-bible.mjs).
 * KJV and WEB, both public domain. Each book is one JSON file of
 * chapters → verses; the service worker keeps a book once it has been read,
 * so Scripture works offline.
 */

export type Translation = "kjv" | "web";

export const TRANSLATIONS: { id: Translation; label: string; long: string }[] = [
  { id: "kjv", label: "KJV", long: "King James Version" },
  { id: "web", label: "WEB", long: "World English Bible" },
];

export interface BookInfo {
  id: string;
  name: string;
  chapters: number;
  testament: "OT" | "NT";
}

export interface Passage {
  /** Book id, e.g. "joh". */
  book: string;
  chapter: number;
  /** First verse; omitted for a whole chapter. */
  verse?: number;
  /** Last verse, inclusive; defaults to `verse`. */
  to?: number;
}

let booksPromise: Promise<BookInfo[]> | null = null;
const bookCache = new Map<string, Promise<string[][]>>();

export function loadBooks(): Promise<BookInfo[]> {
  booksPromise ??= fetch("/bible/books.json").then((r) => {
    if (!r.ok) throw new Error("Could not load the Bible index");
    return r.json() as Promise<BookInfo[]>;
  }).catch((e) => { booksPromise = null; throw e; });
  return booksPromise;
}

export function loadBook(t: Translation, book: string): Promise<string[][]> {
  const key = `${t}/${book}`;
  let p = bookCache.get(key);
  if (!p) {
    p = fetch(`/bible/${t}/${book}.json`).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${book}`);
      return r.json() as Promise<string[][]>;
    });
    p.catch(() => bookCache.delete(key));
    bookCache.set(key, p);
  }
  return p;
}

/** Verses of a passage as [number, text] pairs. */
export async function loadPassage(t: Translation, p: Passage): Promise<[number, string][]> {
  const chapters = await loadBook(t, p.book);
  const verses = chapters[p.chapter - 1] ?? [];
  const from = p.verse ?? 1;
  const to = p.to ?? p.verse ?? verses.length;
  const out: [number, string][] = [];
  for (let v = from; v <= to && v <= verses.length; v++) out.push([v, verses[v - 1]]);
  return out;
}

const NAMES: Record<string, string> = {};

/** "John 3:16-17" — needs the index loaded once for book names. */
export function formatRef(p: Passage, books?: BookInfo[]): string {
  if (books && !NAMES[p.book]) for (const b of books) NAMES[b.id] = b.name;
  const name = NAMES[p.book] ?? p.book.toUpperCase();
  if (!p.verse) return `${name} ${p.chapter}`;
  return `${name} ${p.chapter}:${p.verse}${p.to && p.to !== p.verse ? `–${p.to}` : ""}`;
}

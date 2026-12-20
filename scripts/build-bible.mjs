// Builds the offline Bible served from /public/bible.
//
// Both translations are public domain:
//   KJV  — scrollmapper/bible_databases formats/json/KJV.json
//          https://raw.githubusercontent.com/scrollmapper/bible_databases/master/formats/json/KJV.json
//   WEB  — eBible.org verse-per-line text, eng-web_vpl.txt inside
//          https://ebible.org/Scriptures/eng-web_vpl.zip
//
// Usage: node scripts/build-bible.mjs <KJV.json> <eng-web_vpl.txt>
//
// Output: public/bible/books.json and public/bible/{kjv,web}/{id}.json, where
// each book file is string[][] — chapters of verses, both 1-based by index+1.
// One small file per book keeps the first verse fast and lets the service
// worker cache only what has been read.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [kjvPath, webPath] = process.argv.slice(2);
if (!kjvPath || !webPath) {
  console.error("Usage: node scripts/build-bible.mjs <KJV.json> <eng-web_vpl.txt>");
  process.exit(1);
}

// The 66-book Protestant canon, in order, keyed by the eBible WEB codes.
const BOOKS = [
  ["GEN", "Genesis"], ["EXO", "Exodus"], ["LEV", "Leviticus"], ["NUM", "Numbers"], ["DEU", "Deuteronomy"],
  ["JOS", "Joshua"], ["JDG", "Judges"], ["RUT", "Ruth"], ["1SA", "1 Samuel"], ["2SA", "2 Samuel"],
  ["1KI", "1 Kings"], ["2KI", "2 Kings"], ["1CH", "1 Chronicles"], ["2CH", "2 Chronicles"], ["EZR", "Ezra"],
  ["NEH", "Nehemiah"], ["EST", "Esther"], ["JOB", "Job"], ["PSA", "Psalms"], ["PRO", "Proverbs"],
  ["ECC", "Ecclesiastes"], ["SOL", "Song of Solomon"], ["ISA", "Isaiah"], ["JER", "Jeremiah"], ["LAM", "Lamentations"],
  ["EZE", "Ezekiel"], ["DAN", "Daniel"], ["HOS", "Hosea"], ["JOE", "Joel"], ["AMO", "Amos"],
  ["OBA", "Obadiah"], ["JON", "Jonah"], ["MIC", "Micah"], ["NAH", "Nahum"], ["HAB", "Habakkuk"],
  ["ZEP", "Zephaniah"], ["HAG", "Haggai"], ["ZEC", "Zechariah"], ["MAL", "Malachi"],
  ["MAT", "Matthew"], ["MAR", "Mark"], ["LUK", "Luke"], ["JOH", "John"], ["ACT", "Acts"],
  ["ROM", "Romans"], ["1CO", "1 Corinthians"], ["2CO", "2 Corinthians"], ["GAL", "Galatians"], ["EPH", "Ephesians"],
  ["PHI", "Philippians"], ["COL", "Colossians"], ["1TH", "1 Thessalonians"], ["2TH", "2 Thessalonians"], ["1TI", "1 Timothy"],
  ["2TI", "2 Timothy"], ["TIT", "Titus"], ["PHM", "Philemon"], ["HEB", "Hebrews"], ["JAM", "James"],
  ["1PE", "1 Peter"], ["2PE", "2 Peter"], ["1JO", "1 John"], ["2JO", "2 John"], ["3JO", "3 John"],
  ["JUD", "Jude"], ["REV", "Revelation"],
];

const out = join(process.cwd(), "public", "bible");
mkdirSync(join(out, "kjv"), { recursive: true });
mkdirSync(join(out, "web"), { recursive: true });

// ── KJV: same canonical order, so match by position ──────────────────────
const kjv = JSON.parse(readFileSync(kjvPath, "utf8"));
if (kjv.books.length !== 66) throw new Error(`KJV: expected 66 books, got ${kjv.books.length}`);
const kjvBooks = kjv.books.map((b) =>
  b.chapters.map((c) => c.verses.map((v) => String(v.text).replace(/\s+/g, " ").trim()))
);

// ── WEB: "GEN 1:1 text" per line; skip the deuterocanon ──────────────────
const canon = new Set(BOOKS.map(([id]) => id));
const webBooks = new Map();
for (const line of readFileSync(webPath, "utf8").split(/\r?\n/)) {
  const m = /^(\w{3}) (\d+):(\d+) (.*)$/.exec(line);
  if (!m || !canon.has(m[1])) continue;
  const [, id, ch, vs, text] = m;
  if (!webBooks.has(id)) webBooks.set(id, []);
  const chapters = webBooks.get(id);
  const c = Number(ch) - 1;
  chapters[c] ??= [];
  chapters[c][Number(vs) - 1] = text.trim();
}

const index = [];
BOOKS.forEach(([code, name], i) => {
  const id = code.toLowerCase();
  const k = kjvBooks[i];
  const w = webBooks.get(code);
  if (!w) throw new Error(`WEB: missing ${code}`);
  // Verse numbering occasionally differs; a hole would serialise as null.
  const clean = (chs) => chs.map((vs) => Array.from(vs ?? [], (v) => v ?? ""));
  writeFileSync(join(out, "kjv", `${id}.json`), JSON.stringify(clean(k)));
  writeFileSync(join(out, "web", `${id}.json`), JSON.stringify(clean(w)));
  index.push({ id, name, chapters: k.length, testament: i < 39 ? "OT" : "NT" });
});

writeFileSync(join(out, "books.json"), JSON.stringify(index));
console.log(`Wrote ${index.length} books × 2 translations to public/bible`);

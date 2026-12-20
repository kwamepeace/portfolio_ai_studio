"use client";

import { Fragment, type ReactNode } from "react";

/** Inline formatting: **bold**, *italic*, `code`. Built as React nodes rather
 *  than HTML, so note content can never inject markup. */
function renderInline(text: string, keyBase: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;

  while ((m = pattern.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const token = m[0];
    const key = `${keyBase}-i${i++}`;
    if (token.startsWith("**")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`")) {
      nodes.push(<code key={key} className="note-code">{token.slice(1, -1)}</code>);
    } else {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    last = m.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "ul"; items: { text: string; checked: boolean | null }[] }
  | { kind: "ol"; start: number; items: string[] }
  | { kind: "quote"; lines: string[] }
  | { kind: "rule" }
  | { kind: "p"; lines: string[] };

const BULLET = /^\s*[-*+][ \t]+(?:(\[[ xX]\])[ \t]+)?(.*)$/;
const ORDERED = /^\s*(\d+)[.)][ \t]+(.*)$/;
const HEADING = /^(#{1,4})[ \t]+(.*)$/;
const QUOTE = /^>[ \t]?(.*)$/;
const RULE = /^\s*([-*_])\1{2,}\s*$/;

/** Group note lines into renderable blocks. */
function parseBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");

  for (const line of lines) {
    const last = blocks[blocks.length - 1];

    if (RULE.test(line)) { blocks.push({ kind: "rule" }); continue; }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ kind: "heading", level: heading[1].length, text: heading[2] });
      continue;
    }

    const bullet = BULLET.exec(line);
    if (bullet) {
      const item = {
        text: bullet[2],
        checked: bullet[1] ? bullet[1].toLowerCase() === "[x]" : null,
      };
      if (last?.kind === "ul") last.items.push(item);
      else blocks.push({ kind: "ul", items: [item] });
      continue;
    }

    const ordered = ORDERED.exec(line);
    if (ordered) {
      if (last?.kind === "ol") last.items.push(ordered[2]);
      else blocks.push({ kind: "ol", start: Number(ordered[1]) || 1, items: [ordered[2]] });
      continue;
    }

    const quote = QUOTE.exec(line);
    if (quote) {
      if (last?.kind === "quote") last.lines.push(quote[1]);
      else blocks.push({ kind: "quote", lines: [quote[1]] });
      continue;
    }

    if (line.trim() === "") {
      // Blank line closes whatever block was open.
      if (last?.kind === "p") blocks.push({ kind: "p", lines: [] });
      continue;
    }

    if (last?.kind === "p" && last.lines.length > 0) last.lines.push(line);
    else blocks.push({ kind: "p", lines: [line] });
  }

  return blocks.filter((b) => b.kind !== "p" || b.lines.length > 0);
}

/** Renders a vault note with light markdown-style formatting: headings, bullet
 *  and numbered lists, checklists, quotes, rules, and inline emphasis. */
export default function NoteView({ content }: { content: string }) {
  const blocks = parseBlocks(content);

  if (blocks.length === 0) {
    return <p className="note-empty">This note is empty.</p>;
  }

  return (
    <div className="note-view">
      {blocks.map((block, bi) => {
        const key = `b${bi}`;
        switch (block.kind) {
          case "heading": {
            const Tag = (["h3", "h4", "h5", "h6"] as const)[Math.min(block.level, 4) - 1];
            return <Tag key={key}>{renderInline(block.text, key)}</Tag>;
          }
          case "rule":
            return <hr key={key} />;
          case "ul":
            return (
              <ul key={key} className={block.items.some((i) => i.checked !== null) ? "note-checklist" : undefined}>
                {block.items.map((item, ii) => (
                  <li key={`${key}-${ii}`} className={item.checked ? "note-done" : undefined}>
                    {item.checked !== null && (
                      <i
                        className={item.checked ? "fas fa-square-check" : "far fa-square"}
                        aria-hidden="true"
                      />
                    )}
                    <span>{renderInline(item.text, `${key}-${ii}`)}</span>
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={key} start={block.start}>
                {block.items.map((item, ii) => (
                  <li key={`${key}-${ii}`}>{renderInline(item, `${key}-${ii}`)}</li>
                ))}
              </ol>
            );
          case "quote":
            return (
              <blockquote key={key}>
                {block.lines.map((l, li) => (
                  <Fragment key={`${key}-${li}`}>
                    {renderInline(l, `${key}-${li}`)}
                    {li < block.lines.length - 1 && <br />}
                  </Fragment>
                ))}
              </blockquote>
            );
          default:
            return (
              <p key={key}>
                {block.lines.map((l, li) => (
                  <Fragment key={`${key}-${li}`}>
                    {renderInline(l, `${key}-${li}`)}
                    {li < block.lines.length - 1 && <br />}
                  </Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
}

/** First meaningful line of a note, stripped of markers — for list previews. */
export function notePreview(content: string, maxLength = 90): string {
  const line = content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(HEADING, "$2").replace(BULLET, "$2").replace(ORDERED, "$2").trim())
    .find((l) => l.length > 0);

  if (!line) return "Empty note";
  const clean = line.replace(/\*\*|\*|`/g, "");
  return clean.length > maxLength ? `${clean.slice(0, maxLength).trimEnd()}…` : clean;
}

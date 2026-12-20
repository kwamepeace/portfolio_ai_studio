"use client";

import { useLayoutEffect, useRef } from "react";

interface NoteEditorProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  minHeight?: number;
  required?: boolean;
  autoFocus?: boolean;
}

/** Matches a list line: indent, marker (1. / 1) / - / * / +), spacing,
 *  optional checkbox, then the content. */
const LIST_LINE = /^(\s*)(?:(\d+)([.)])|([-*+]))([ \t]+)(\[[ xX]\][ \t]+)?(.*)$/;

/** Plain-text note editor with list auto-continuation:
 *  Enter after "1. item" starts "2. ", after "- item" starts "- ", and after a
 *  checkbox line starts a fresh unchecked box. Enter on an empty list item ends
 *  the list instead of adding another marker. */
export default function NoteEditor({
  value,
  onChange,
  placeholder,
  minHeight = 200,
  required,
  autoFocus,
}: NoteEditorProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);

  // Restore the caret after a programmatic edit, once React has painted the
  // new value — otherwise it jumps to the end of the textarea.
  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    if (caret !== null && ref.current) {
      ref.current.selectionStart = ref.current.selectionEnd = caret;
      pendingCaret.current = null;
    }
  });

  function applyEdit(next: string, caret: number) {
    pendingCaret.current = caret;
    onChange(next);
  }

  function insertAtCaret(marker: string) {
    const ta = ref.current;
    if (!ta) return;
    const { selectionStart, value: v } = ta;
    const lineStart = v.lastIndexOf("\n", selectionStart - 1) + 1;
    const atLineStart = lineStart === selectionStart;
    const prefix = atLineStart ? "" : "\n";
    const next = v.slice(0, selectionStart) + prefix + marker + v.slice(selectionStart);
    applyEdit(next, selectionStart + prefix.length + marker.length);
    ta.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.metaKey) return;

    const ta = e.currentTarget;
    const { selectionStart, selectionEnd, value: v } = ta;
    if (selectionStart !== selectionEnd) return;   // leave selections alone

    const lineStart = v.lastIndexOf("\n", selectionStart - 1) + 1;
    const line = v.slice(lineStart, selectionStart);
    const m = LIST_LINE.exec(line);
    if (!m) return;

    const [, indent, num, delim, bullet, gap, checkbox, content] = m;
    e.preventDefault();

    // Empty item → break out of the list and drop the dangling marker.
    if (content.trim() === "") {
      const next = v.slice(0, lineStart) + "\n" + v.slice(selectionStart);
      applyEdit(next, lineStart + 1);
      return;
    }

    const marker = num ? `${Number(num) + 1}${delim}` : bullet;
    const insert = `\n${indent}${marker}${gap}${checkbox ? "[ ] " : ""}`;
    const next = v.slice(0, selectionStart) + insert + v.slice(selectionStart);
    applyEdit(next, selectionStart + insert.length);
  }

  const toolbar: { icon: string; title: string; marker: string }[] = [
    { icon: "fas fa-heading",       title: "Heading",        marker: "## " },
    { icon: "fas fa-list-ul",       title: "Bullet list",    marker: "- " },
    { icon: "fas fa-list-ol",       title: "Numbered list",  marker: "1. " },
    { icon: "fas fa-square-check",  title: "Checklist item", marker: "- [ ] " },
  ];

  return (
    <div className="note-editor">
      <div className="note-editor-toolbar">
        {toolbar.map((t) => (
          <button
            key={t.marker}
            type="button"
            title={t.title}
            aria-label={t.title}
            onClick={() => insertAtCaret(t.marker)}
          >
            <i className={t.icon} />
          </button>
        ))}
        <span className="note-editor-hint">Enter continues lists automatically</span>
      </div>
      <textarea
        ref={ref}
        className="form-control note-editor-area"
        style={{ minHeight, resize: "vertical" }}
        placeholder={placeholder}
        value={value}
        required={required}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}

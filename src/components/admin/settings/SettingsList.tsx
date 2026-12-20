"use client";

/**
 * Android-style settings list: a small caption over a rounded group of rows,
 * each row an icon tile, a title with one line of detail, and a trailing
 * control. Rows with onClick are buttons with a pressed state.
 */

export function SettingsGroup({ title, note, children }: { title?: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="os-set-group">
      {title && <h2 className="os-set-head">{title}</h2>}
      <div className="os-set-card">{children}</div>
      {note && <p className="os-set-note">{note}</p>}
    </section>
  );
}

interface RowProps {
  icon: string;
  /** Icon tile colour; any CSS colour. */
  tone?: string;
  title: React.ReactNode;
  sub?: React.ReactNode;
  trailing?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Renders the row as a <label> so tapping anywhere flips the switch inside. */
  asLabel?: boolean;
  chevron?: boolean;
}

export function SettingsRow({ icon, tone = "var(--os-accent)", title, sub, trailing, onClick, disabled, danger, asLabel, chevron }: RowProps) {
  const body = (
    <>
      <span className="os-set-ico" style={{ "--tone": tone } as React.CSSProperties}>
        <i className={`fas fa-${icon}`} />
      </span>
      <span className="os-set-text">
        <span className="os-set-title">{title}</span>
        {sub && <span className="os-set-sub">{sub}</span>}
      </span>
      {trailing && <span className="os-set-trail">{trailing}</span>}
      {chevron && <i className="fas fa-chevron-right os-set-chev" />}
    </>
  );
  const cls = `os-set-row${danger ? " danger" : ""}`;

  if (onClick) {
    return (
      <button type="button" className={`${cls} tappable`} onClick={onClick} disabled={disabled}>
        {body}
      </button>
    );
  }
  if (asLabel) return <label className={`${cls} tappable`}>{body}</label>;
  return <div className={cls}>{body}</div>;
}

/** A switch for a row's trailing slot. */
export function SettingsSwitch({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="settings-switch"
      aria-label={label}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

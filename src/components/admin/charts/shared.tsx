"use client";

import { useId } from "react";

/**
 * Shared pieces of the Life OS chart kit. Colours are CSS variables, so every
 * chart follows the light/dark theme without re-rendering; SVG presentation
 * attributes accept var() in every browser the app targets.
 */

export const SERIES = [
  "var(--os-c1)",
  "var(--os-c2)",
  "var(--os-c3)",
  "var(--os-c4)",
  "var(--os-c5)",
  "var(--os-c6)",
] as const;

export const seriesColor = (i: number) => SERIES[i % SERIES.length];

/** Whole cedis above 100, pesewas below — the precision people read at that size. */
export const ghs = (n: number) =>
  `₵${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: Math.abs(n) < 100 ? 2 : 0 })}`;

/** Axis labels: ₵1.2k, ₵3.4M. */
export const ghsShort = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `₵${(n / 1_000_000).toFixed(1)}M`;
  if (a >= 1000) return `₵${(n / 1000).toFixed(a >= 10_000 ? 0 : 1)}k`;
  return `₵${Math.round(n)}`;
};

/** A useId that is safe inside url(#…) — React's ids carry characters SVG refs reject. */
export function useSvgId(prefix: string) {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

interface TooltipEntry {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

interface TooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: TooltipEntry[];
  format?: (n: number) => string;
  labelKey?: string;
}

/** Glass tooltip used by every chart in the kit. */
export function ChartTooltip({ active, label, payload, format = ghs, labelKey }: TooltipProps) {
  if (!active || !payload?.length) return null;
  const heading = labelKey ? String(payload[0]?.payload?.[labelKey] ?? label ?? "") : label;
  return (
    <div className="os-tooltip">
      {heading !== undefined && heading !== "" && <div className="os-tooltip-label">{heading}</div>}
      {payload.map((p, i) => (
        <div className="os-tooltip-row" key={`${p.dataKey ?? i}`}>
          <span><i style={{ background: p.color }} />{p.name}</span>
          <strong>{format(Number(p.value) || 0)}</strong>
        </div>
      ))}
    </div>
  );
}

interface CardProps {
  title: string;
  subtitle?: string;
  /** Headline figure under the title, e.g. "₵3,842". */
  kpi?: string;
  /** Percent change; sign picks the colour unless invert is set (spending up is bad). */
  delta?: number | null;
  invertDelta?: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function ChartCard({ title, subtitle, kpi, delta, invertDelta, action, children, className }: CardProps) {
  const good = delta != null && (invertDelta ? delta <= 0 : delta >= 0);
  return (
    <section className={`glass-card os-chart-card ${className ?? ""}`}>
      <header className="os-chart-head">
        <div>
          <h3 className="os-chart-title">{title}</h3>
          {subtitle && <p className="os-chart-sub">{subtitle}</p>}
          {kpi && (
            <div className="os-chart-kpi">
              <strong>{kpi}</strong>
              {delta != null && Number.isFinite(delta) && (
                <span className={`os-delta ${good ? "up" : "down"}`}>
                  <i className={`fas fa-arrow-${delta >= 0 ? "up" : "down"}`} />
                  {Math.abs(delta).toFixed(1)}%
                </span>
              )}
            </div>
          )}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

interface SegmentProps<T extends string | number> {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  format?: (v: T) => string;
}

export function Segment<T extends string | number>({ options, value, onChange, format }: SegmentProps<T>) {
  return (
    <div className="os-segment" role="tablist">
      {options.map((o) => (
        <button
          key={String(o)}
          type="button"
          role="tab"
          aria-selected={o === value}
          className={o === value ? "active" : undefined}
          onClick={() => onChange(o)}
        >
          {format ? format(o) : String(o)}
        </button>
      ))}
    </div>
  );
}

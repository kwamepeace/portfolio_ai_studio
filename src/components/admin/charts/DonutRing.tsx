"use client";

import { useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { ghs, seriesColor } from "./shared";

export interface Slice {
  name: string;
  value: number;
  color?: string;
}

interface Props {
  data: Slice[];
  centerLabel?: string;
  format?: (n: number) => string;
  /** Rows shown in the breakdown; the remainder folds into "Other". */
  maxRows?: number;
}

/**
 * A thin, rounded donut with the total in the middle and a breakdown list
 * beside it (bar per row, like the reference's "Breakdown"). Hovering a slice
 * or a row lifts that one and dims the rest, so the two read as one control.
 */
export default function DonutRing({ data, centerLabel = "Total", format = ghs, maxRows = 6 }: Props) {
  const [active, setActive] = useState<number | null>(null);

  const sorted = [...data].filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  const rows: Slice[] = sorted.length > maxRows
    ? [...sorted.slice(0, maxRows - 1), { name: "Other", value: sorted.slice(maxRows - 1).reduce((s, d) => s + d.value, 0) }]
    : sorted;
  const total = rows.reduce((s, d) => s + d.value, 0);
  const colors = rows.map((r, i) => r.color ?? seriesColor(i));

  if (total <= 0) return <div className="os-chart-empty">Nothing to show yet</div>;

  const shown = active != null ? rows[active] : null;

  return (
    <div className="os-donut">
      <div className="os-donut-ring os-chart">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={rows}
              dataKey="value"
              nameKey="name"
              innerRadius="74%"
              outerRadius="96%"
              paddingAngle={rows.length > 1 ? 3 : 0}
              cornerRadius={8}
              stroke="none"
              startAngle={90}
              endAngle={-270}
              onMouseEnter={(_, i) => setActive(i)}
              onMouseLeave={() => setActive(null)}
              animationDuration={800}
            >
              {rows.map((r, i) => (
                <Cell
                  key={r.name}
                  fill={colors[i]}
                  fillOpacity={active == null || active === i ? 1 : 0.3}
                  style={{ transition: "fill-opacity .2s", cursor: "pointer" }}
                />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="os-donut-center">
          <small>{shown ? shown.name : centerLabel}</small>
          <strong>{format(shown ? shown.value : total)}</strong>
          {shown && <small>{Math.round((shown.value / total) * 100)}%</small>}
        </div>
      </div>

      <div className="os-breakdown">
        {rows.map((r, i) => {
          const pct = (r.value / total) * 100;
          return (
            <div
              key={r.name}
              className={`os-breakdown-row${active != null && active !== i ? " dim" : ""}`}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
            >
              <span className="os-breakdown-name"><i style={{ background: colors[i] }} />{r.name}</span>
              <span className="os-breakdown-val">{format(r.value)}</span>
              <span className="os-breakdown-pct">{Math.round(pct)}%</span>
              <span className="os-breakdown-bar"><span style={{ width: `${pct}%`, background: colors[i] }} /></span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

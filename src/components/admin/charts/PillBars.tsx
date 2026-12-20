"use client";

import { useState } from "react";
import {
  Bar, BarChart, Cell, CartesianGrid, Line, ComposedChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { ChartTooltip, ghs, ghsShort, useSvgId } from "./shared";

interface Props<T> {
  data: T[];
  xKey: keyof T & string;
  yKey: keyof T & string;
  name?: string;
  height?: number;
  /** A ceiling line; bars above it turn the "over" colour. */
  cap?: number | null;
  capLabel?: string;
  /** Optional trend line drawn over the bars (e.g. a 7-day average). */
  lineKey?: keyof T & string;
  lineName?: string;
  /** Index to light up when nothing is hovered — usually today. */
  highlight?: number;
  showYAxis?: boolean;
  format?: (n: number) => string;
}

/**
 * Rounded bars on a faint full-height track, the "Daily Spending" chart from
 * the reference. The hovered bar (or today) is solid; the rest step back so
 * the eye lands on one day at a time. Days over the cap glow red.
 */
export default function PillBars<T extends object>({
  data, xKey, yKey, name = "Spent", height = 220, cap = null, capLabel, lineKey, lineName = "Average",
  highlight, showYAxis = false, format = ghs,
}: Props<T>) {
  const id = useSvgId("bars");
  const [hover, setHover] = useState<number | null>(null);
  const focus = hover ?? highlight ?? data.length - 1;
  const many = data.length > 20;
  const Chart = lineKey ? ComposedChart : BarChart;

  return (
    <div className="os-chart" style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <Chart
          data={data}
          margin={{ top: 14, right: 4, left: showYAxis ? -6 : 4, bottom: 0 }}
          onMouseMove={(s) => setHover(typeof s?.activeTooltipIndex === "number" ? s.activeTooltipIndex : null)}
          onMouseLeave={() => setHover(null)}
        >
          <defs>
            <linearGradient id={`${id}-on`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--os-accent-2)" />
              <stop offset="100%" stopColor="var(--os-accent)" />
            </linearGradient>
            <linearGradient id={`${id}-over`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ff8a8f" />
              <stop offset="100%" stopColor="var(--os-neg)" />
            </linearGradient>
          </defs>
          {showYAxis && <CartesianGrid vertical={false} stroke="var(--os-grid)" />}
          <XAxis dataKey={xKey} axisLine={false} tickLine={false} dy={6} minTickGap={many ? 16 : 4} />
          <YAxis hide={!showYAxis} axisLine={false} tickLine={false} width={50} tickFormatter={ghsShort} />
          <Tooltip cursor={false} content={<ChartTooltip format={format} />} />
          {cap != null && (
            <ReferenceLine
              y={cap}
              stroke="var(--os-warn)"
              strokeDasharray="5 5"
              strokeWidth={1.5}
              label={{ value: capLabel ?? `cap ${format(cap)}`, position: "insideTopRight", fill: "var(--os-warn)", fontSize: 10, fontWeight: 600 }}
            />
          )}
          <Bar
            dataKey={yKey}
            name={name}
            radius={[99, 99, 99, 99]}
            maxBarSize={many ? 14 : 30}
            background={{ fill: "var(--os-track)", radius: 99 }}
            animationDuration={700}
          >
            {data.map((d, i) => {
              const v = Number(d[yKey]) || 0;
              const over = cap != null && v > cap;
              return (
                <Cell
                  key={i}
                  fill={over ? `url(#${id}-over)` : `url(#${id}-on)`}
                  fillOpacity={i === focus ? 1 : over ? 0.75 : 0.55}
                  style={{ transition: "fill-opacity .2s" }}
                />
              );
            })}
          </Bar>
          {lineKey && (
            <Line
              type="monotone"
              dataKey={lineKey}
              name={lineName}
              stroke="var(--os-c3)"
              strokeWidth={2.25}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--os-surface)" }}
            />
          )}
        </Chart>
      </ResponsiveContainer>
    </div>
  );
}

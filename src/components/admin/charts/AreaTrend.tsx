"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip, ghsShort, seriesColor, useSvgId } from "./shared";

export interface AreaSeries {
  key: string;
  name: string;
  /** CSS colour; defaults to the kit's series order. */
  color?: string;
}

interface Props<T> {
  data: T[];
  xKey: keyof T & string;
  series: AreaSeries[];
  height?: number;
  format?: (n: number) => string;
  showYAxis?: boolean;
}

/**
 * Smooth gradient areas with a soft glow under each line — the "Performance"
 * chart from the reference, but with any number of series. The fill fades to
 * nothing so overlapping series stay readable.
 */
export default function AreaTrend<T extends object>({
  data, xKey, series, height = 240, format, showYAxis = true,
}: Props<T>) {
  const id = useSvgId("area");
  const colors = series.map((s, i) => s.color ?? seriesColor(i));

  return (
    <div className="os-chart" style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 6, left: showYAxis ? -6 : 6, bottom: 0 }}>
          <defs>
            {series.map((s, i) => (
              <linearGradient key={s.key} id={`${id}-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={colors[i]} stopOpacity={0.32} />
                <stop offset="70%" stopColor={colors[i]} stopOpacity={0.06} />
                <stop offset="100%" stopColor={colors[i]} stopOpacity={0} />
              </linearGradient>
            ))}
            <filter id={`${id}-glow`} x="-10%" y="-30%" width="120%" height="160%">
              <feGaussianBlur stdDeviation="5" result="blur" />
              <feOffset dy="6" result="drop" />
              <feComponentTransfer in="drop" result="soft"><feFuncA type="linear" slope="0.45" /></feComponentTransfer>
              <feMerge><feMergeNode in="soft" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--os-grid)" />
          <XAxis dataKey={xKey} axisLine={false} tickLine={false} dy={8} minTickGap={12} />
          <YAxis
            hide={!showYAxis}
            axisLine={false}
            tickLine={false}
            width={52}
            tickFormatter={(v: number) => (format ? format(v) : ghsShort(v))}
          />
          <Tooltip
            cursor={{ stroke: "var(--os-rule-strong)", strokeDasharray: "4 4" }}
            content={<ChartTooltip format={format} />}
          />
          {series.map((s, i) => (
            <Area
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.name}
              stroke={colors[i]}
              strokeWidth={2.5}
              fill={`url(#${id}-${i})`}
              filter={`url(#${id}-glow)`}
              dot={false}
              activeDot={{ r: 5, strokeWidth: 3, stroke: "var(--os-surface)", fill: colors[i] }}
              animationDuration={900}
              animationEasing="ease-out"
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

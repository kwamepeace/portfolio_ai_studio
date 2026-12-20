"use client";

import { Area, AreaChart, ResponsiveContainer } from "recharts";
import { useSvgId } from "./shared";

interface Props {
  values: number[];
  color?: string;
  height?: number;
}

/** A tiny trend for stat tiles: no axes, no tooltip, just the shape. */
export default function Sparkline({ values, color = "var(--os-accent)", height = 40 }: Props) {
  const id = useSvgId("spark");
  const data = values.map((v, i) => ({ i, v }));
  if (data.length < 2) return null;
  return (
    <div className="os-chart" style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area type="monotone" dataKey="v" stroke={color} strokeWidth={2} fill={`url(#${id})`} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

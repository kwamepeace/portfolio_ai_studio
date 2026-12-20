"use client";

import { AreaTrend, ChartCard, DonutRing, PillBars, ghs } from "@/components/admin/charts";

interface ChartProps {
  cashFlowData: { month: string; income: number; expenses: number }[];
  portfolioData: { name: string; value: number }[];
  weekData: { day: string; spent: number }[];
  weekSpent: number;
  /** % change against the previous seven days; null when there is nothing to compare. */
  weekDelta: number | null;
}

export default function DashboardCharts({ cashFlowData, portfolioData, weekData, weekSpent, weekDelta }: ChartProps) {
  // Net for the latest month against the one before it — the headline a
  // cash-flow chart exists to answer.
  const last = cashFlowData.at(-1);
  const prev = cashFlowData.at(-2);
  const net = last ? last.income - last.expenses : 0;
  const prevNet = prev ? prev.income - prev.expenses : null;
  const delta = prevNet ? ((net - prevNet) / Math.abs(prevNet)) * 100 : null;

  return (
    <div className="os-chart-grid">
      <ChartCard
        title="Spent this week"
        subtitle="Last 7 days against the 7 before"
        kpi={ghs(weekSpent)}
        delta={weekDelta}
        invertDelta
      >
        <PillBars data={weekData} xKey="day" yKey="spent" height={190} />
      </ChartCard>

      <ChartCard
        title="Cash flow"
        subtitle={last ? `Net in ${last.month}` : "Income against spending"}
        kpi={last ? `${net < 0 ? "−" : "+"}${ghs(net)}` : undefined}
        delta={delta}
      >
        {cashFlowData.length > 0 ? (
          <>
            <AreaTrend
              data={cashFlowData}
              xKey="month"
              height={190}
              series={[
                { key: "income", name: "Income", color: "var(--os-pos)" },
                { key: "expenses", name: "Spending", color: "var(--os-accent)" },
              ]}
            />
            <div className="os-legend">
              <span><i style={{ background: "var(--os-pos)" }} />Income</span>
              <span><i style={{ background: "var(--os-accent)" }} />Spending</span>
            </div>
          </>
        ) : (
          <div className="os-chart-empty">Not enough data for a trend yet</div>
        )}
      </ChartCard>

      <ChartCard title="Portfolio allocation" subtitle="Where your invested money sits">
        <DonutRing data={portfolioData} centerLabel="Invested" />
      </ChartCard>
    </div>
  );
}

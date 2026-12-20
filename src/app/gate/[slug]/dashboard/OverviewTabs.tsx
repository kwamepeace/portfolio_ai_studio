"use client";

import React, { useState } from "react";

interface OverviewTabsProps {
  portfolio: React.ReactNode;
  debts: React.ReactNode;
  productivity: React.ReactNode;
  accountInfo: React.ReactNode;
}

type OverviewTab = "money" | "productivity" | "account";

const tabs: { id: OverviewTab; label: string }[] = [
  { id: "money", label: "Portfolio & debts" },
  { id: "productivity", label: "Productivity" },
  { id: "account", label: "Account" },
];

export default function OverviewTabs({ portfolio, debts, productivity, accountInfo }: OverviewTabsProps) {
  const [activeTab, setActiveTab] = useState<OverviewTab>("money");

  return (
    <section className="overview-tabs os-overview-tabs">
      <div className="os-segment" role="tablist" aria-label="Overview sections">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={activeTab === tab.id ? "active" : undefined}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="overview-tab-panel" role="tabpanel">
        {activeTab === "money" && (
          <div className="overview-tab-grid">
            {portfolio}
            {debts}
          </div>
        )}
        {activeTab === "productivity" && (
          <div className="overview-tab-grid overview-tab-grid--single">{productivity}</div>
        )}
        {activeTab === "account" && (
          <div className="overview-tab-grid overview-tab-grid--single">{accountInfo}</div>
        )}
      </div>
    </section>
  );
}

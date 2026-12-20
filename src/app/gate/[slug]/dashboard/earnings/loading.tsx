export default function EarningsLoading() {
  return (
    <div className="earnings-page">
      {/* Hero banner */}
      <div className="skeleton sk-hero" style={{ minHeight: 120 }} />

      {/* Charts + list */}
      <div className="earnings-body">
        <div className="skeleton sk-chart" style={{ minHeight: 280 }} />
        <div className="skeleton sk-card" style={{ minHeight: 280 }} />
      </div>
    </div>
  );
}

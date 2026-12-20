export default function DashboardLoading() {
  return (
    <div className="admin-page">
      {/* Header */}
      <div className="admin-page-header">
        <div className="skeleton sk-line-lg" style={{ width: "160px" }} />
        <div className="skeleton sk-line" style={{ width: "280px", marginTop: "0.5rem" }} />
      </div>

      {/* Net Worth Hero */}
      <div className="skeleton sk-hero" style={{ marginBottom: "1.5rem" }} />

      {/* Period pills */}
      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1.25rem" }}>
        {[100, 90, 80].map((w) => (
          <div key={w} className="skeleton" style={{ width: w, height: 32, borderRadius: 100 }} />
        ))}
      </div>

      {/* KPI row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(170px, 100%), 1fr))", gap: "1rem", marginBottom: "1.5rem" }}>
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="skeleton sk-stat" />
        ))}
      </div>

      {/* Account balance row */}
      <div className="account-balance-grid">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton sk-stat" />
        ))}
      </div>

      {/* 3 snapshot panels */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(280px, 100%), 1fr))", gap: "1.25rem", marginBottom: "1.5rem" }}>
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="skeleton sk-chart" />
        ))}
      </div>

      {/* Bottom 3 panels */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(280px, 100%), 1fr))", gap: "1.25rem" }}>
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="skeleton sk-chart" style={{ minHeight: 240 }} />
        ))}
      </div>
    </div>
  );
}

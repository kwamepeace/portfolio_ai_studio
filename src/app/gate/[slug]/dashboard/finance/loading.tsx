export default function FinanceLoading() {
  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="skeleton sk-line-lg" style={{ width: "180px" }} />
        <div className="skeleton sk-line" style={{ width: "220px", marginTop: "0.5rem" }} />
      </div>

      {/* Stat cards */}
      <div className="admin-stats-grid" style={{ marginBottom: "2rem" }}>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton sk-stat" />
        ))}
      </div>

      {/* Charts */}
      <div className="admin-section-grid" style={{ marginBottom: "2rem" }}>
        <div className="skeleton sk-chart" />
        <div className="skeleton sk-chart" />
      </div>

      {/* Form placeholder */}
      <div className="skeleton sk-card" style={{ minHeight: 120, marginBottom: "2rem" }} />

      {/* Table rows */}
      <div className="skeleton sk-card" style={{ minHeight: 300 }} />
    </div>
  );
}

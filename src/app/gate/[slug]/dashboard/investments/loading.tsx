export default function InvestmentsLoading() {
  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="skeleton sk-line-lg" style={{ width: "200px" }} />
        <div className="skeleton sk-line" style={{ width: "240px", marginTop: "0.5rem" }} />
      </div>

      {/* Summary cards */}
      <div className="admin-stats-grid" style={{ marginBottom: "2rem" }}>
        <div className="skeleton sk-stat" />
        <div className="skeleton sk-stat" />
      </div>

      {/* Form card */}
      <div className="skeleton sk-card" style={{ minHeight: 160, marginBottom: "2rem" }} />

      {/* Table sections */}
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="skeleton sk-card" style={{ minHeight: 140, marginBottom: "1.5rem" }} />
      ))}
    </div>
  );
}

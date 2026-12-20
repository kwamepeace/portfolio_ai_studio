export default function DebtsLoading() {
  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="skeleton sk-line-lg" style={{ width: "140px" }} />
        <div className="skeleton sk-line" style={{ width: "260px", marginTop: "0.5rem" }} />
      </div>

      {/* Stat cards */}
      <div className="admin-stats-grid" style={{ marginBottom: "2rem" }}>
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="skeleton sk-stat" />
        ))}
      </div>

      {/* Debt cards */}
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="skeleton sk-card" style={{ minHeight: 100, marginBottom: "1rem" }} />
      ))}
    </div>
  );
}

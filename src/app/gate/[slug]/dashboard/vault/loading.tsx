export default function VaultLoading() {
  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="skeleton sk-line-lg" style={{ width: "120px" }} />
        <div className="skeleton sk-line" style={{ width: "240px", marginTop: "0.5rem" }} />
      </div>

      {/* Tab row */}
      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1.5rem" }}>
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="skeleton" style={{ width: 100, height: 36, borderRadius: 8 }} />
        ))}
      </div>

      {/* Item cards */}
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="skeleton sk-card" style={{ minHeight: 80, marginBottom: "1rem" }} />
      ))}
    </div>
  );
}

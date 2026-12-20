export default function CrmLoading() {
  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="skeleton sk-line-lg" style={{ width: "100px" }} />
        <div className="skeleton sk-line" style={{ width: "200px", marginTop: "0.5rem" }} />
      </div>

      {/* Field skeletons */}
      <div className="skeleton sk-card" style={{ minHeight: 300 }}>
        <div style={{ padding: "1.5rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="skeleton sk-line" style={{ width: `${80 - i * 15}%` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

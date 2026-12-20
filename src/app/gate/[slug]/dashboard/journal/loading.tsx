export default function JournalLoading() {
  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="skeleton sk-line-lg" style={{ width: "140px" }} />
        <div className="skeleton sk-line" style={{ width: "200px", marginTop: "0.5rem" }} />
      </div>

      <div className="os-journal-layout">
        {/* Entry list sidebar */}
        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 48, borderRadius: 8 }} />
          ))}
        </div>

        {/* Editor area */}
        <div className="skeleton sk-card" style={{ minHeight: 400 }} />
      </div>
    </div>
  );
}

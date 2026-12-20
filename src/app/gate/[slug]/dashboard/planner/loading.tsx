export default function PlannerLoading() {
  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="skeleton sk-line-lg" style={{ width: "160px" }} />
        <div className="skeleton sk-line" style={{ width: "220px", marginTop: "0.5rem" }} />
      </div>

      {/* Date bar */}
      <div className="skeleton" style={{ height: 40, borderRadius: 8, marginBottom: "1.5rem", width: "260px" }} />

      {/* Task rows */}
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="skeleton" style={{ height: 48, borderRadius: 8, marginBottom: "0.75rem" }} />
      ))}
    </div>
  );
}

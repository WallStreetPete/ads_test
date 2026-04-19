"use client";
import { useStore } from "../lib/store";

export function ScenesPanel() {
  const ops = useStore((s) => s.ops);
  // For v0, we surface a live job/op feed in lieu of a true scene-card grid.
  const scenes = ops.filter((o) => o.type.startsWith("scene") || o.type.startsWith("render") || o.type.startsWith("publish"));
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: 14, borderBottom: "1px solid #21212e", display: "flex", justifyContent: "space-between" }}>
        <strong>scenes & jobs</strong>
        <span style={{ color: "var(--muted)", fontSize: 12 }}>{scenes.length} events</span>
      </div>
      <div className="scroll" style={{ flex: 1, overflowY: "auto", padding: 12, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10, alignContent: "start" }}>
        {scenes.length === 0 && <div style={{ color: "var(--muted)", fontSize: 13 }}>Scenes appear here as the agent generates talking-head, b-roll, renders, and quality checks.</div>}
        {scenes.map((s) => (
          <div key={s.id} style={{ background: "var(--panel-2)", borderRadius: 10, padding: 10 }}>
            <div style={{ fontSize: 12, color: "var(--accent-2)", fontWeight: 700 }}>{s.type}</div>
            <pre style={{ fontSize: 11, color: "var(--muted)", whiteSpace: "pre-wrap", margin: "6px 0 0", maxHeight: 90, overflow: "hidden" }}>
              {JSON.stringify(s.payload, null, 2)}
            </pre>
            <div style={{ fontSize: 10, color: "var(--muted)", marginTop: 6 }}>{new Date(s.ts).toLocaleTimeString()}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

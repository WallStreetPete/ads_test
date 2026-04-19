"use client";
import { useEffect, useState } from "react";
import { useStore } from "../lib/store";

type Job = { id: string; kind: string; status: string; created_at: number; latency_ms?: number; output_json?: string };

export function Timeline() {
  const projectId = useStore((s) => s.projectId);
  const ops = useStore((s) => s.ops);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [latestRender, setLatestRender] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    fetch(`/api/projects/${projectId}`)
      .then((r) => r.json())
      .then((j) => {
        setJobs(j.jobs ?? []);
        const renders: Job[] = (j.jobs ?? []).filter((x: Job) => x.kind === "render.ad" && x.status === "done");
        if (renders.length) {
          try {
            const out = JSON.parse(renders[0].output_json ?? "{}");
            const p = out?.finalPath ?? null;
            if (p) {
              const idx = p.indexOf("outputs");
              const rel = idx >= 0 ? p.slice(idx + "outputs".length).replace(/\\/g, "/") : p;
              setLatestRender(`/files/outputs${rel}`);
            }
          } catch {}
        }
      });
  }, [projectId, ops.length]);

  return (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "180px 1fr" }}>
      <div style={{ borderRight: "1px solid #21212e", padding: 10 }}>
        <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>preview</div>
        {latestRender ? (
          <video src={latestRender} controls style={{ width: "100%", aspectRatio: "9/16", borderRadius: 8, background: "#000" }} />
        ) : (
          <div style={{ width: "100%", aspectRatio: "9/16", background: "var(--panel-2)", borderRadius: 8, display: "grid", placeItems: "center", color: "var(--muted)", fontSize: 11 }}>
            no render yet
          </div>
        )}
      </div>
      <div className="scroll" style={{ overflowY: "auto", padding: 10 }}>
        <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>recent jobs</div>
        <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ color: "var(--muted)", textAlign: "left" }}>
              <th>kind</th><th>status</th><th>latency</th><th>when</th>
            </tr>
          </thead>
          <tbody>
            {jobs.slice(0, 24).map((j) => (
              <tr key={j.id} style={{ borderTop: "1px solid #21212e" }}>
                <td style={{ padding: "4px 0", fontFamily: "ui-monospace, monospace" }}>{j.kind}</td>
                <td style={{ color: j.status === "done" ? "var(--ok)" : j.status === "failed" ? "var(--err)" : "var(--warn)" }}>{j.status}</td>
                <td>{j.latency_ms ? `${(j.latency_ms / 1000).toFixed(1)}s` : ""}</td>
                <td>{new Date(j.created_at).toLocaleTimeString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

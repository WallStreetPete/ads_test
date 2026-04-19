import { headers } from "next/headers";

async function fetchRuns() {
  const r = await fetch("http://localhost:4000/api/admin/runs?days=30", { cache: "no-store" }).catch(() => null);
  if (!r || !r.ok) return { jobs: [] as any[], rollup: null };
  return r.json();
}

const fmtUSD = (cents: number | null | undefined) => `$${(((cents ?? 0) as number) / 100).toFixed(2)}`;

export default async function AdminRunsPage() {
  await headers();
  const { jobs, rollup } = await fetchRuns();
  const totals = rollup?.totals ?? { calls: 0, cents: 0, failures: 0 };
  return (
    <div style={{ padding: 24, color: "var(--ink)", display: "flex", flexDirection: "column", gap: 24 }}>
      <h1>tool-call runs</h1>

      <section style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
        <Stat label="calls (30d)" value={totals.calls ?? 0} />
        <Stat label="spend (30d)" value={fmtUSD(totals.cents)} />
        <Stat label="failures (30d)" value={totals.failures ?? 0} />
      </section>

      {rollup?.byKind?.length ? (
        <section>
          <h2 style={{ fontSize: 14, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 1 }}>cost by tool</h2>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead><tr style={{ textAlign: "left", color: "var(--muted)" }}>
              <th>kind</th><th>calls</th><th>spend</th><th>avg latency</th>
            </tr></thead>
            <tbody>
              {rollup.byKind.map((r: any) => (
                <tr key={r.kind} style={{ borderTop: "1px solid #21212e" }}>
                  <td style={{ fontFamily: "ui-monospace, monospace" }}>{r.kind}</td>
                  <td>{r.calls}</td>
                  <td>{fmtUSD(r.cents)}</td>
                  <td>{r.latency_total_ms && r.calls ? `${(r.latency_total_ms / r.calls / 1000).toFixed(2)}s` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {rollup?.byDay?.length ? (
        <section>
          <h2 style={{ fontSize: 14, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 1 }}>spend by day</h2>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead><tr style={{ textAlign: "left", color: "var(--muted)" }}>
              <th>day</th><th>calls</th><th>spend</th>
            </tr></thead>
            <tbody>
              {rollup.byDay.map((r: any) => (
                <tr key={r.day} style={{ borderTop: "1px solid #21212e" }}>
                  <td>{r.day}</td><td>{r.calls}</td><td>{fmtUSD(r.cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <section>
        <h2 style={{ fontSize: 14, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 1 }}>recent runs</h2>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", color: "var(--muted)" }}>
              <th>kind</th><th>status</th><th>latency</th><th>cost</th><th>created</th><th>error</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((j: any) => (
              <tr key={j.id} style={{ borderTop: "1px solid #21212e" }}>
                <td style={{ fontFamily: "ui-monospace, monospace" }}>{j.kind}</td>
                <td style={{ color: j.status === "done" ? "var(--ok)" : j.status === "failed" ? "var(--err)" : "var(--warn)" }}>{j.status}</td>
                <td>{j.latency_ms ? `${(j.latency_ms / 1000).toFixed(2)}s` : "—"}</td>
                <td>{fmtUSD(j.cost_cents)}</td>
                <td>{new Date(j.created_at).toLocaleString()}</td>
                <td style={{ color: "var(--err)" }}>{j.error ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div style={{ background: "#161622", border: "1px solid #21212e", borderRadius: 8, padding: "12px 18px", minWidth: 160 }}>
      <div style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 1 }}>{label}</div>
      <div style={{ fontSize: 22, marginTop: 4 }}>{value}</div>
    </div>
  );
}

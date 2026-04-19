"use client";
import { useEffect, useState } from "react";

type Rollup = { totals?: { calls?: number; cents?: number; failures?: number } };

export function CostPill() {
  const [r, setR] = useState<Rollup | null>(null);
  const [warn, setWarn] = useState(false);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch("/api/admin/runs?days=1", { cache: "no-store" });
        if (!res.ok) return;
        const j = await res.json();
        if (stop) return;
        setR(j.rollup ?? null);
        setWarn(((j.rollup?.totals?.cents ?? 0) as number) >= 500);
      } catch { /* ignore */ }
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => { stop = true; clearInterval(id); };
  }, []);

  const cents = r?.totals?.cents ?? 0;
  const calls = r?.totals?.calls ?? 0;
  const failures = r?.totals?.failures ?? 0;

  return (
    <a
      href="/admin/runs"
      title={`${calls} calls today (${failures} failed) — click for breakdown`}
      style={{
        position: "fixed", top: 12, right: 12, zIndex: 50,
        display: "flex", alignItems: "center", gap: 8,
        padding: "6px 12px", borderRadius: 999,
        background: warn ? "rgba(255, 90, 90, 0.18)" : "rgba(40, 40, 60, 0.78)",
        color: warn ? "#ff8a8a" : "var(--ink, #e6e6f0)",
        border: `1px solid ${warn ? "#5a1f1f" : "#2a2a3b"}`,
        textDecoration: "none", fontSize: 12, fontFamily: "ui-monospace, monospace",
        backdropFilter: "blur(6px)",
      }}
    >
      <span style={{ width: 8, height: 8, borderRadius: 999, background: warn ? "#ff5a5a" : "#5fd068" }} />
      <span>today: ${(cents / 100).toFixed(2)}</span>
      <span style={{ opacity: 0.6 }}>· {calls} calls</span>
      {failures > 0 && <span style={{ color: "#ff8a8a" }}>· {failures} fail</span>}
    </a>
  );
}

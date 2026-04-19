"use client";
import { useEffect, useState } from "react";
import { useStore } from "../lib/store";

type BrandKit = {
  id: string;
  name: string;
  brand_color: string;
  accent_color?: string | null;
  font_family?: string | null;
  tone_of_voice?: string | null;
  cta_url?: string | null;
};

export function BrandKitsPanel() {
  const projectId = useStore((s) => s.projectId);
  const ops = useStore((s) => s.ops);
  const [kits, setKits] = useState<BrandKit[]>([]);
  const [attachedId, setAttachedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refetch = () => {
    fetch("/api/brand-kits")
      .then((r) => r.json())
      .then((j) => setKits(j.brand_kits ?? []))
      .catch(() => setKits([]));
    if (projectId) {
      fetch(`/api/projects/${projectId}`)
        .then((r) => r.json())
        .then((j) => setAttachedId(j?.project?.flags?.brand_kit_id ?? null))
        .catch(() => {});
    }
  };

  useEffect(refetch, [projectId, ops.filter((o) => o.type.startsWith("project.brand_kit") || o.type === "brand_kit.created").length]);

  async function attach(id: string) {
    if (!projectId) return;
    setBusy(id);
    try {
      await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: `Use the project_attach_brand_kit tool to attach brand_kit_id "${id}" to project "${projectId}". Reply with one short sentence confirming.` }),
      }).then((r) => r.text());
      setAttachedId(id);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div style={{ borderTop: "1px solid #21212e", padding: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <strong style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: 1, color: "var(--muted)" }}>brand kits</strong>
      </div>
      {kits.length === 0 ? (
        <div style={{ color: "var(--muted)", fontSize: 12 }}>
          None yet. Try: <em>"Make a brand kit named Acme, color #0a84ff, CTA https://acme.com"</em>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {kits.map((k) => {
            const active = attachedId === k.id;
            return (
              <button
                key={k.id}
                onClick={() => !active && attach(k.id)}
                disabled={busy === k.id || active}
                style={{
                  display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 8,
                  background: active ? "rgba(95, 208, 104, 0.12)" : "var(--panel-2, #161622)",
                  border: `1px solid ${active ? "#2f6f3a" : "#21212e"}`,
                  color: "var(--ink)", textAlign: "left", cursor: active ? "default" : "pointer",
                  opacity: busy === k.id ? 0.6 : 1,
                }}
              >
                <span style={{ width: 14, height: 14, borderRadius: 4, background: k.brand_color, flexShrink: 0, border: "1px solid rgba(255,255,255,0.1)" }} />
                {k.accent_color && (
                  <span style={{ width: 8, height: 8, borderRadius: 4, background: k.accent_color, flexShrink: 0 }} />
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{k.name}</div>
                  {k.tone_of_voice && (
                    <div style={{ fontSize: 11, color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {k.tone_of_voice}
                    </div>
                  )}
                </div>
                {active && <span style={{ fontSize: 10, color: "#5fd068" }}>● active</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

"use client";
import { useEffect, useState } from "react";
import { useStore } from "../lib/store";
import { BrandKitsPanel } from "./BrandKitsPanel";

type Actor = {
  slug: string; name: string; reference_image: string;
  variants: Array<{ id: string; file: string; setting: string; wardrobe: string }>;
  voice_id?: string;
};

export function ActorsPanel() {
  const projectId = useStore((s) => s.projectId);
  const ops = useStore((s) => s.ops);
  const [actors, setActors] = useState<Actor[]>([]);

  // Refetch when project loads, or whenever an actor.* op fires.
  useEffect(() => {
    if (!projectId) return;
    fetch(`/api/projects/${projectId}`)
      .then((r) => r.json())
      .then((j) => {
        const slugs: string[] = j?.project?.actors ?? [];
        Promise.all(slugs.map((s) => fetch(`/files/actors/${s}/profile.json`).then((r) => r.json()).catch(() => null)))
          .then((list) => setActors(list.filter(Boolean)));
      });
  }, [projectId, ops.filter((o) => o.type.startsWith("actor")).length]);

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: 14, borderBottom: "1px solid #21212e" }}><strong>actors</strong></div>
      <div className="scroll" style={{ flex: 1, overflowY: "auto", padding: 12 }}>
        {actors.length === 0 ? (
          <div style={{ color: "var(--muted)", fontSize: 13 }}>
            No actors yet. Try saying:<br /><br />
            <em>"Build an actor named Maya — 29, Latina, curly dark hair, indie-dev coffee-shop vibe."</em>
          </div>
        ) : actors.map((a) => (
          <div key={a.slug} style={{ marginBottom: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
              <img src={`/files/actors/${a.slug}/${a.reference_image}`} alt="" style={{ width: 44, height: 44, borderRadius: 8, objectFit: "cover" }} />
              <div>
                <div style={{ fontWeight: 700 }}>{a.name}</div>
                <div style={{ fontSize: 11, color: "var(--muted)" }}>
                  {a.variants?.length ?? 0} variants · {a.voice_id ? "voice ✓" : "no voice"}
                </div>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
              {(a.variants ?? []).slice(0, 12).map((v) => (
                <div key={v.id} title={`${v.setting} · ${v.wardrobe}`} style={{ position: "relative" }}>
                  <img
                    src={`/files/actors/${a.slug}/${v.file.replace(/\\/g, "/")}`}
                    alt={v.id}
                    style={{ width: "100%", aspectRatio: "9/16", objectFit: "cover", borderRadius: 6 }}
                  />
                  <span style={{ position: "absolute", bottom: 2, right: 2, background: "rgba(0,0,0,0.7)", color: "white", fontSize: 10, padding: "1px 4px", borderRadius: 4 }}>
                    {v.id}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <BrandKitsPanel />
    </div>
  );
}

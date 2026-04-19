"use client";
import { useEffect, useState } from "react";
import { useStore } from "../lib/store";

type ProjectRow = { id: string; name: string; updated_at: number };

export function ProjectSwitcher() {
  const projectId = useStore((s) => s.projectId);
  const setProject = useStore((s) => s.setProject);
  const ops = useStore((s) => s.ops);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState("");

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then((j) => setProjects(j.projects ?? []))
      .catch(() => {});
  }, [ops.filter((o) => o.type === "project.created").length]);

  const active = projects.find((p) => p.id === projectId);

  async function createProject() {
    const name = draftName.trim() || "Untitled";
    setCreating(false);
    setDraftName("");
    const r = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: `Create a new project named "${name}". Then return the project_id.` }),
    });
    await r.text();
    const j = await fetch("/api/projects").then((res) => res.json());
    setProjects(j.projects ?? []);
    if (j.projects?.[0]?.id) setProject(j.projects[0].id);
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <select
        value={projectId ?? ""}
        onChange={(e) => setProject(e.target.value)}
        title="Switch project"
        style={{
          padding: "6px 10px", borderRadius: 8,
          background: "var(--panel-2, #161622)", color: "var(--ink, #e6e6f0)",
          border: "1px solid #2a2a3b", fontSize: 12, fontFamily: "ui-monospace, monospace",
          maxWidth: 240,
        }}
      >
        {projects.length === 0 && <option value="">— no projects —</option>}
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.id.slice(0, 8)}
          </option>
        ))}
      </select>
      {creating ? (
        <>
          <input
            autoFocus value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") createProject(); if (e.key === "Escape") { setCreating(false); setDraftName(""); } }}
            placeholder="project name"
            style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid #2a2a3b", background: "var(--panel-2)", color: "var(--ink)", fontSize: 12, width: 180 }}
          />
          <button onClick={createProject} style={btn("primary")}>add</button>
          <button onClick={() => { setCreating(false); setDraftName(""); }} style={btn()}>×</button>
        </>
      ) : (
        <button onClick={() => setCreating(true)} title="New project" style={btn()}>+ new</button>
      )}
      {active && <span style={{ fontSize: 11, color: "var(--muted)" }}>{new Date(active.updated_at).toLocaleDateString()}</span>}
    </div>
  );
}

function btn(kind: "primary" | "default" = "default"): React.CSSProperties {
  return {
    padding: "5px 10px", borderRadius: 6,
    background: kind === "primary" ? "var(--accent, #5b6cff)" : "var(--panel-2, #161622)",
    color: kind === "primary" ? "white" : "var(--ink, #e6e6f0)",
    border: "1px solid #2a2a3b", cursor: "pointer", fontSize: 12, fontWeight: 600,
  };
}

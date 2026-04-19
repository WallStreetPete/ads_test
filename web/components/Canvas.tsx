"use client";
import { useEffect, useState } from "react";
import { useStore } from "../lib/store";
import { ChatRail } from "./ChatRail";
import { ActorsPanel } from "./ActorsPanel";
import { ScenesPanel } from "./ScenesPanel";
import { Timeline } from "./Timeline";
import { CostPill } from "./CostPill";
import { ProjectSwitcher } from "./ProjectSwitcher";

export function Canvas() {
  const projectId = useStore((s) => s.projectId);
  const setProject = useStore((s) => s.setProject);
  const addOp = useStore((s) => s.addOp);
  const [projectName, setProjectName] = useState("");

  // Subscribe to SSE event bus
  useEffect(() => {
    const es = new EventSource("/api/events");
    es.addEventListener("op", (e) => {
      try { addOp(JSON.parse((e as MessageEvent).data)); } catch {}
    });
    return () => es.close();
  }, [addOp]);

  // Load or create project
  useEffect(() => {
    if (projectId) return;
    fetch("/api/projects").then((r) => r.json()).then((j) => {
      if (j.projects?.length) setProject(j.projects[0].id);
    });
  }, [projectId, setProject]);

  async function createProject() {
    const name = projectName.trim() || "Untitled Project";
    const r = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: `Create a new project named "${name}". Then return the project_id.` }),
    });
    // The server streams; for simplicity, just refetch project list and pick latest.
    await r.text();
    fetch("/api/projects").then((r) => r.json()).then((j) => {
      if (j.projects?.length) setProject(j.projects[0].id);
    });
  }

  if (!projectId) {
    return (
      <main style={{ height: "100vh", display: "grid", placeItems: "center" }}>
        <CostPill />
        <div style={{ width: 360, padding: 32, background: "var(--panel)", borderRadius: 16 }}>
          <h2 style={{ marginTop: 0 }}>New project</h2>
          <input
            value={projectName} onChange={(e) => setProjectName(e.target.value)}
            placeholder="Project name (e.g. 'DevTool Q2 launch')"
            style={{ width: "100%", padding: "10px 12px", borderRadius: 8, background: "var(--panel-2)", color: "var(--ink)", border: "1px solid #2a2a3b" }}
          />
          <button onClick={createProject} style={{ marginTop: 12, width: "100%", padding: "10px 12px", borderRadius: 8, background: "var(--accent)", color: "white", border: 0, fontWeight: 700 }}>
            Create
          </button>
        </div>
      </main>
    );
  }

  return (
    <main style={{ height: "100vh", display: "grid", gridTemplateRows: "44px 1fr", gap: 8, padding: 8 }}>
      <CostPill />
      <header style={{ display: "flex", alignItems: "center", gap: 12, padding: "6px 10px", background: "var(--panel)", borderRadius: 10 }}>
        <strong style={{ fontSize: 13, letterSpacing: 0.4 }}>ai-ad-studio</strong>
        <ProjectSwitcher />
      </header>
      <div style={{ display: "grid", gridTemplateColumns: "320px 1fr 380px", gridTemplateRows: "1fr 220px", gap: 8, minHeight: 0 }}>
        <div style={{ gridRow: "1 / span 2", background: "var(--panel)", borderRadius: 12, overflow: "hidden" }}>
          <ActorsPanel />
        </div>
        <div style={{ background: "var(--panel)", borderRadius: 12, overflow: "hidden" }}>
          <ScenesPanel />
        </div>
        <div style={{ gridRow: "1 / span 2", background: "var(--panel)", borderRadius: 12, overflow: "hidden" }}>
          <ChatRail />
        </div>
        <div style={{ background: "var(--panel)", borderRadius: 12, overflow: "hidden" }}>
          <Timeline />
        </div>
      </div>
    </main>
  );
}

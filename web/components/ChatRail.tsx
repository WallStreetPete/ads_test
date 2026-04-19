"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useStore, type ChatEvent } from "../lib/store";

export function ChatRail() {
  const chat = useStore((s) => s.chat);
  const pushChat = useStore((s) => s.pushChat);
  const isStreaming = useStore((s) => s.isStreaming);
  const setStreaming = useStore((s) => s.setStreaming);
  const projectId = useStore((s) => s.projectId);
  const ops = useStore((s) => s.ops);

  const latestAd = useMemo(() => {
    const op = ops.find(
      (o) => o.type === "ad.completed" && (!projectId || o.projectId === projectId) && o.payload?.final_path,
    );
    return op ? { adId: op.payload.ad_id as string, finalPath: op.payload.final_path as string } : null;
  }, [ops, projectId]);
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const tail = useRef<HTMLDivElement>(null);

  useEffect(() => { tail.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [chat]);

  async function send(message: string) {
    if (!message.trim() || isStreaming) return;
    pushChat({ kind: "user", text: message });
    setText("");
    setStreaming(true);
    const fullPrompt = projectId
      ? `Active project_id: ${projectId}.\n\nUser: ${message}`
      : message;
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: fullPrompt }),
    });
    if (!res.body) { setStreaming(false); return; }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let asstAcc = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const events = buf.split("\n\n");
      buf = events.pop() ?? "";
      for (const e of events) {
        const lines = e.split("\n");
        const dataLine = lines.find((l) => l.startsWith("data:"));
        if (!dataLine) continue;
        const data = dataLine.slice(5).trim();
        if (!data) continue;
        let parsed: any;
        try { parsed = JSON.parse(data); } catch { continue; }
        if (parsed.type === "assistant_text") {
          asstAcc += parsed.text;
          pushChat({ kind: "assistant", text: parsed.text } as ChatEvent);
        } else if (parsed.type === "tool_use") {
          pushChat({ kind: "tool_use", name: parsed.name, input: parsed.input });
        } else if (parsed.type === "tool_result") {
          pushChat({ kind: "tool_result", ok: parsed.ok, preview: parsed.preview });
        } else if (parsed.type === "result") {
          pushChat({ kind: "result", turns: parsed.turns, cost: parsed.cost_usd });
        }
      }
    }
    setStreaming(false);
  }

  // Push-to-talk: hold Space (when input not focused) → record → on release transcribe and send
  useEffect(() => {
    const onDown = async (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      e.preventDefault();
      if (recording) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream, { mimeType: "audio/webm" });
        chunksRef.current = [];
        rec.ondataavailable = (ev) => { if (ev.data.size) chunksRef.current.push(ev.data); };
        rec.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunksRef.current, { type: "audio/webm" });
          const fd = new FormData();
          fd.append("file", blob, "ptt.webm");
          const r = await fetch("/api/transcribe", { method: "POST", body: fd });
          const j = await r.json();
          if (j.text) await send(j.text);
        };
        rec.start();
        recorderRef.current = rec;
        setRecording(true);
      } catch (err) { console.error(err); }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      if (!recording) return;
      e.preventDefault();
      recorderRef.current?.stop();
      setRecording(false);
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => { window.removeEventListener("keydown", onDown); window.removeEventListener("keyup", onUp); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording]);

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: 14, borderBottom: "1px solid #21212e", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong>director</strong>
        <span style={{ color: recording ? "var(--accent)" : "var(--muted)", fontSize: 12 }}>
          {recording ? "● recording…" : "hold space to talk"}
        </span>
      </div>
      <div className="scroll" style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
        {chat.map((e, i) => <ChatBubble key={i} e={e} />)}
        <div ref={tail} />
      </div>
      {latestAd && <PreviewCard adId={latestAd.adId} finalPath={latestAd.finalPath} send={send} disabled={isStreaming} />}
      <form
        onSubmit={(ev) => { ev.preventDefault(); send(text); }}
        style={{ padding: 12, borderTop: "1px solid #21212e", display: "flex", gap: 8 }}
      >
        <input
          value={text} onChange={(e) => setText(e.target.value)} disabled={isStreaming}
          placeholder={isStreaming ? "thinking…" : "ask the director… (or hold space)"}
          style={{ flex: 1, padding: "10px 12px", borderRadius: 8, background: "var(--panel-2)", border: "1px solid #2a2a3b", color: "var(--ink)" }}
        />
        <button disabled={isStreaming || !text.trim()} style={{ padding: "10px 14px", borderRadius: 8, background: "var(--accent)", color: "white", border: 0, fontWeight: 700 }}>
          Send
        </button>
      </form>
    </div>
  );
}

function ChatBubble({ e }: { e: ChatEvent }) {
  if (e.kind === "user") return <div style={bubble("user")}>{e.text}</div>;
  if (e.kind === "assistant") return <div style={bubble("assistant")}>{e.text}</div>;
  if (e.kind === "tool_use")
    return (
      <details style={tool("use")}>
        <summary style={{ cursor: "pointer", color: "var(--accent-2)" }}>⟶ {e.name}</summary>
        <pre style={{ whiteSpace: "pre-wrap", color: "var(--muted)", fontSize: 11, margin: "6px 0 0" }}>{JSON.stringify(e.input, null, 2)}</pre>
      </details>
    );
  if (e.kind === "tool_result")
    return (
      <details style={tool(e.ok ? "ok" : "err")}>
        <summary style={{ cursor: "pointer", color: e.ok ? "var(--ok)" : "var(--err)" }}>⟵ {e.ok ? "ok" : "err"}</summary>
        <pre style={{ whiteSpace: "pre-wrap", color: "var(--muted)", fontSize: 11, margin: "6px 0 0" }}>{e.preview}</pre>
      </details>
    );
  if (e.kind === "result") return <div style={{ ...bubble("system"), opacity: 0.7 }}>— turn done · {e.turns} turns · ${(e.cost ?? 0).toFixed(3)}</div>;
  return null;
}

function bubble(kind: "user" | "assistant" | "system") {
  const colors = {
    user: { bg: "var(--accent)", color: "white", align: "flex-end" },
    assistant: { bg: "var(--panel-2)", color: "var(--ink)", align: "flex-start" },
    system: { bg: "transparent", color: "var(--muted)", align: "center" },
  } as const;
  const c = colors[kind];
  return { background: c.bg, color: c.color, padding: "8px 12px", borderRadius: 12, alignSelf: c.align, maxWidth: "92%", whiteSpace: "pre-wrap", fontSize: 14 } as React.CSSProperties;
}
function tool(_kind: "use" | "ok" | "err") {
  return { background: "var(--panel-2)", borderRadius: 8, padding: "6px 10px", fontSize: 12 } as React.CSSProperties;
}

function PreviewCard({ adId, finalPath, send, disabled }: { adId: string; finalPath: string; send: (s: string) => Promise<void>; disabled: boolean }) {
  // Resolve ./outputs/foo/bar.mp4 → /files/outputs/foo/bar.mp4 (Fastify static).
  const src = useMemo(() => toFilesUrl(finalPath), [finalPath]);
  const [scheduling, setScheduling] = useState(false);
  return (
    <div style={{ padding: "10px 12px", borderTop: "1px solid #21212e", background: "var(--panel)" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
        <strong style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 1, color: "var(--muted)" }}>latest render · {adId}</strong>
        <span style={{ fontSize: 10, color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 220 }} title={finalPath}>{finalPath}</span>
      </div>
      <video src={src} controls preload="metadata" style={{ width: "100%", borderRadius: 8, background: "#000", aspectRatio: "9/16", maxHeight: 280, objectFit: "contain" }} />
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <button
          disabled={disabled || scheduling}
          onClick={async () => {
            setScheduling(true);
            try {
              await send(`Schedule ad ${adId} (final_path "${finalPath}") for tiktok + reels in 1 hour. Use the publish_schedule tool with scheduled_at_iso = now + 1h.`);
            } finally { setScheduling(false); }
          }}
          style={primaryBtn(disabled || scheduling)}
        >{scheduling ? "scheduling…" : "Schedule → TikTok + Reels"}</button>
        <button
          disabled={disabled}
          onClick={() => send(`Run quality_check on ad ${adId} (final_path "${finalPath}"). Report which gates pass and what to fix.`)}
          style={secondaryBtn(disabled)}
        >Re-grade</button>
      </div>
    </div>
  );
}

function toFilesUrl(absOrRelPath: string): string {
  // Output paths are like "outputs/<campaign>/<ad>/final.mp4" or absolute. Server static is /files/outputs/.
  const norm = absOrRelPath.replace(/\\/g, "/");
  const m = norm.match(/(?:^|\/)outputs\/(.+)$/);
  if (m) return `/files/outputs/${m[1]}`;
  // Fall back to the raw path; the user will see a broken poster but the path is still readable in the title.
  return norm;
}

function primaryBtn(disabled: boolean): React.CSSProperties {
  return {
    padding: "8px 12px", borderRadius: 8,
    background: "var(--accent, #5b6cff)", color: "white",
    border: 0, fontWeight: 700, fontSize: 12,
    cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1, flex: 1,
  };
}
function secondaryBtn(disabled: boolean): React.CSSProperties {
  return {
    padding: "8px 12px", borderRadius: 8,
    background: "var(--panel-2, #161622)", color: "var(--ink, #e6e6f0)",
    border: "1px solid #2a2a3b", fontWeight: 600, fontSize: 12,
    cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1,
  };
}

"use client";
import { create } from "zustand";

export type Op = { id: string; ts: number; type: string; projectId?: string; payload: any };
export type ChatEvent =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "tool_use"; name: string; input: any }
  | { kind: "tool_result"; ok: boolean; preview: string }
  | { kind: "result"; turns?: number; cost?: number };

type State = {
  projectId: string | null;
  setProject: (id: string) => void;
  ops: Op[];
  addOp: (op: Op) => void;
  chat: ChatEvent[];
  pushChat: (e: ChatEvent) => void;
  isStreaming: boolean;
  setStreaming: (v: boolean) => void;
};

export const useStore = create<State>((set) => ({
  projectId: typeof window !== "undefined" ? localStorage.getItem("project_id") : null,
  setProject: (id) => { if (typeof window !== "undefined") localStorage.setItem("project_id", id); set({ projectId: id }); },
  ops: [],
  addOp: (op) => set((s) => ({ ops: [op, ...s.ops].slice(0, 500) })),
  chat: [],
  pushChat: (e) => set((s) => ({ chat: [...s.chat, e] })),
  isStreaming: false,
  setStreaming: (v) => set({ isStreaming: v }),
}));

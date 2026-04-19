/* Tiny in-process event bus. The agent + tools emit "ops" here; the SSE handler fans out to web clients. */

import { EventEmitter } from "node:events";
import { nanoid } from "nanoid";

export type Op = {
  id: string;
  ts: number;
  projectId?: string;
  type: string;        // e.g. "actor.variant.added"
  payload: Record<string, unknown>;
};

class Bus extends EventEmitter {
  emitOp(op: Omit<Op, "id" | "ts">) {
    const full: Op = { id: nanoid(8), ts: Date.now(), ...op };
    this.emit("op", full);
    return full;
  }
}

export const bus = new Bus();
bus.setMaxListeners(0);

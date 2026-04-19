/* Tiny, dep-free structured logger. */

type Level = "debug" | "info" | "warn" | "error";
const COLORS: Record<Level, string> = {
  debug: "\x1b[90m",
  info: "\x1b[36m",
  warn: "\x1b[33m",
  error: "\x1b[31m",
};
const RESET = "\x1b[0m";

const isVerbose = () => process.env.LOG_LEVEL === "debug" || process.env.DEBUG === "1";

function emit(level: Level, scope: string, msg: string, extra?: Record<string, unknown>) {
  if (level === "debug" && !isVerbose()) return;
  const ts = new Date().toISOString().slice(11, 23);
  const tag = `${COLORS[level]}${level.toUpperCase().padEnd(5)}${RESET}`;
  let line = `${ts} ${tag} [${scope}] ${msg}`;
  if (extra && Object.keys(extra).length) line += " " + JSON.stringify(extra);
  console.error(line);
}

export function logger(scope: string) {
  return {
    debug: (msg: string, extra?: Record<string, unknown>) => emit("debug", scope, msg, extra),
    info: (msg: string, extra?: Record<string, unknown>) => emit("info", scope, msg, extra),
    warn: (msg: string, extra?: Record<string, unknown>) => emit("warn", scope, msg, extra),
    error: (msg: string, extra?: Record<string, unknown>) => emit("error", scope, msg, extra),
  };
}

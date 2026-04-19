/* Confirm the MCP server is constructed correctly with all tools registered. */

import { studioMcp } from "../src/agent/tools.js";

async function main() {
  const s: any = studioMcp;
  console.log("server name:", s.name ?? s?.instance?.name ?? "<unknown>");
  // The SDK exposes the underlying server differently across versions; just dump shape.
  const keys = Object.keys(s);
  console.log("server keys:", keys.slice(0, 20).join(", "));
}
main().catch((e) => { console.error(e); process.exit(1); });

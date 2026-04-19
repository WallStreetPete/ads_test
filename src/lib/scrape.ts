/* Landing-page → text. Tries Firecrawl first (markdown extraction), falls back to Jina Reader. */

import { logger } from "../utils/log.js";

const log = logger("scrape");

export async function scrapeUrl(url: string): Promise<{ url: string; title?: string; text: string; markdown?: string }> {
  const fc = process.env.FIRECRAWL_API_KEY;
  if (fc) {
    try {
      const res = await fetch("https://api.firecrawl.dev/v1/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${fc}` },
        body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: true }),
      });
      if (res.ok) {
        const json: any = await res.json();
        const md = json?.data?.markdown ?? "";
        const title = json?.data?.metadata?.title;
        log.info("firecrawl.ok", { chars: md.length });
        return { url, title, text: md, markdown: md };
      }
      log.warn("firecrawl.bad", { status: res.status });
    } catch (e: any) {
      log.warn("firecrawl.err", { msg: e?.message });
    }
  }
  // Jina Reader (no API key needed, free tier)
  const reader = `https://r.jina.ai/${url}`;
  const res = await fetch(reader, { headers: { Accept: "text/plain" } });
  if (!res.ok) throw new Error(`scrape failed (${res.status}): ${url}`);
  const text = await res.text();
  log.info("jina.ok", { chars: text.length });
  return { url, text, markdown: text };
}

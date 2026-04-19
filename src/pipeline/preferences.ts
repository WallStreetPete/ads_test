/* Read project A/B preferences and turn them into prompt-snippets that bias
   downstream generators (hook formats, variant picks).

   Aggregation strategy: per-project signal is loud; cross-project signal is
   a faint bias so a freshly-created project still benefits from prior wins
   without being overwhelmed by them. Cross-project tallies are weighted
   ~0.5x per-project before merging. */

import { listPreferences } from "../store/projects.js";

const CROSS_PROJECT_WEIGHT = 0.5;

function mergeTallies(local: Record<string, number>, global: Record<string, number>): Record<string, number> {
  const merged: Record<string, number> = { ...local };
  for (const [k, v] of Object.entries(global)) {
    merged[k] = (merged[k] ?? 0) + v * CROSS_PROJECT_WEIGHT;
  }
  return merged;
}

export type HookPreferenceSummary = {
  formatTallies: Record<string, number>;
  topFormats: string[];
  recentWinningLines: string[];
  promptHint: string;
  signalScope: "none" | "project" | "cross-project" | "merged";
};

function tallyHookFormats(prefs: ReturnType<typeof listPreferences>) {
  const tallies: Record<string, number> = {};
  const lines: string[] = [];
  for (const p of prefs) {
    const fmt = p.winner?.format;
    if (typeof fmt === "string") tallies[fmt] = (tallies[fmt] ?? 0) + 1;
    if (typeof p.winner?.line === "string" && lines.length < 5) lines.push(p.winner.line);
  }
  return { tallies, lines };
}

/** axis = "hook". winner shape expected: { format?, line?, ...Hook } */
export function summarizeHookPreferences(projectId?: string): HookPreferenceSummary {
  const localPrefs = projectId ? listPreferences({ projectId, axis: "hook", limit: 100 }) : [];
  const globalPrefs = listPreferences({ axis: "hook", limit: 200 });
  const { tallies: localTallies, lines: localLines } = tallyHookFormats(localPrefs);
  const { tallies: globalTallies, lines: globalLines } = tallyHookFormats(globalPrefs);

  const formatTallies = mergeTallies(localTallies, globalTallies);
  const topFormats = Object.entries(formatTallies).sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 3);
  // Prefer in-project lines first, then top up from cross-project.
  const recentWinningLines = [...localLines, ...globalLines.filter((l) => !localLines.includes(l))].slice(0, 5);

  const hasLocal = localPrefs.length > 0;
  const hasGlobal = globalPrefs.length > localPrefs.length;
  const signalScope: HookPreferenceSummary["signalScope"] =
    !topFormats.length ? "none" : hasLocal && hasGlobal ? "merged" : hasLocal ? "project" : "cross-project";

  let promptHint = "";
  if (topFormats.length > 0) {
    const scopeLabel =
      signalScope === "project"      ? "this project"
      : signalScope === "cross-project" ? "prior projects (no in-project signal yet)"
      : "this project + prior projects (cross-project lower-weighted)";
    promptHint = `\n\nUser preference signal — scope: ${scopeLabel} (bias gently — do not parrot):
- Past winning hook formats (most recent first): ${topFormats.join(", ")}.
- Past winning hook lines for tone reference:
${recentWinningLines.map((l) => `  - "${l}"`).join("\n")}
Lean ~60% of generated hooks toward the winning formats but keep the rest diverse.`;
  }
  return { formatTallies, topFormats, recentWinningLines, promptHint, signalScope };
}

export type VariantPreferenceSummary = {
  axesTallies: { setting: Record<string, number>; lighting: Record<string, number>; angle: Record<string, number>; expression: Record<string, number>; wardrobe: Record<string, number> };
  promptHint: string;
  signalScope: "none" | "project" | "cross-project" | "merged";
};

function tallyVariantAxes(prefs: ReturnType<typeof listPreferences>, actorSlug?: string) {
  const empty = (): Record<string, number> => ({});
  const t = { setting: empty(), lighting: empty(), angle: empty(), expression: empty(), wardrobe: empty() };
  for (const p of prefs) {
    if (actorSlug && p.winner?.actor_slug && p.winner.actor_slug !== actorSlug) continue;
    for (const k of Object.keys(t) as Array<keyof typeof t>) {
      const v = p.winner?.[k];
      if (typeof v === "string") t[k][v] = (t[k][v] ?? 0) + 1;
    }
  }
  return t;
}

/** axis = "actor.variant". winner shape expected: subset of ActorVariant fields. */
export function summarizeVariantPreferences(projectId?: string, actorSlug?: string): VariantPreferenceSummary {
  const localPrefs = projectId ? listPreferences({ projectId, axis: "actor.variant", limit: 200 }) : [];
  const globalPrefs = listPreferences({ axis: "actor.variant", limit: 400 });
  const localT = tallyVariantAxes(localPrefs, actorSlug);
  const globalT = tallyVariantAxes(globalPrefs, actorSlug);
  const t = {
    setting:    mergeTallies(localT.setting,    globalT.setting),
    lighting:   mergeTallies(localT.lighting,   globalT.lighting),
    angle:      mergeTallies(localT.angle,      globalT.angle),
    expression: mergeTallies(localT.expression, globalT.expression),
    wardrobe:   mergeTallies(localT.wardrobe,   globalT.wardrobe),
  };
  const top = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 2);
  const lines = [
    top(t.setting).length    ? `setting: ${top(t.setting).join(", ")}`       : "",
    top(t.lighting).length   ? `lighting: ${top(t.lighting).join(", ")}`     : "",
    top(t.angle).length      ? `angle: ${top(t.angle).join(", ")}`           : "",
    top(t.expression).length ? `expression: ${top(t.expression).join(", ")}` : "",
    top(t.wardrobe).length   ? `wardrobe: ${top(t.wardrobe).join(", ")}`     : "",
  ].filter(Boolean);

  const hasLocal = localPrefs.length > 0;
  const hasGlobal = globalPrefs.length > localPrefs.length;
  const signalScope: VariantPreferenceSummary["signalScope"] =
    !lines.length ? "none" : hasLocal && hasGlobal ? "merged" : hasLocal ? "project" : "cross-project";
  const scopeLabel =
    signalScope === "project"      ? "this project"
    : signalScope === "cross-project" ? "prior projects (no in-project signal yet)"
    : "this project + prior projects (cross-project lower-weighted)";

  const promptHint = lines.length
    ? `\n\nUser preference signal — scope: ${scopeLabel}: prior winning variants tend toward — ${lines.join("; ")}. Prefer variants matching these tags, all else equal.`
    : "";
  return { axesTallies: t, promptHint, signalScope };
}

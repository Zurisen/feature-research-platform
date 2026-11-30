import type { Project, Run, RunEvent } from "./types";

// Turns a run's persisted state into what the 3D view shows: one entity per agent with a live state,
// and "pulses" (messages travelling between agents) for newly arrived events.

export type AgentState = "idle" | "working" | "done" | "error";

export type SceneAgent = {
  id: string; // "developer" or a lead id
  name: string;
  subtitle: string;
  role: "developer" | "lead" | "sceptic";
  state: AgentState;
  text: string;
  color: string;
};

export type TeamMember = { id: string; name: string; kind: "lead" | "explorer" | "estimator"; state: AgentState; color: string };

export const DEVELOPER_ID = "developer";
export const SCEPTIC_ID = "sceptic";
// Lead colours are the data-viz categorical palette in its validated order (identity, never rank),
// stepped separately for light and dark surfaces. Leads beyond the eighth get generated hues (see leadColor).
const PALETTE = {
  light: { developer: "#1a1a18", explorer: "#55534d", estimator: "#7d7b74", sceptic: "#8a8880", leads: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"] },
  dark: { developer: "#edece7", explorer: "#bdbbb3", estimator: "#94928a", sceptic: "#8a8880", leads: ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#0ca30c", "#9085e9", "#e66767"] },
};

function hslHex(h: number, sat: number, light: number) {
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return "#" + [0, 8, 4].map((n) => Math.round(f(n) * 255).toString(16).padStart(2, "0")).join("");
}

/**
 * Every lead gets a colour. The first eight use the palette; the next four fill the hues it leaves out,
 * and any after that step around the hue circle by the golden angle. The colour depends only on the lead's
 * position, so it stays the same across reloads.
 */
export function leadColor(i: number, dark = false) {
  const leads = (dark ? PALETTE.dark : PALETTE.light).leads;
  if (i < leads.length) return leads[i];
  // First fill the gaps the palette leaves (cyan, magenta, olive, brown), then step by the golden angle.
  const gaps: [number, number, number][] = [[187, 0.75, 0.4], [292, 0.55, 0.5], [75, 0.7, 0.36], [25, 0.5, 0.32]];
  const j = i - leads.length;
  const [hue, sat, light] = gaps[j] ?? [(110 + (j - gaps.length) * 137.508) % 360, 0.6, 0.44];
  return dark ? hslHex(hue, Math.min(sat + 0.05, 0.8), light + 0.22) : hslHex(hue, sat, light);
}

type Step = "briefs" | "explore" | "research" | "positions" | "rebuttal" | "revise" | "rank" | "sceptic" | "other";

function step(phase: string): Step {
  if (phase.startsWith("Sceptic agent")) return "sceptic";
  if (phase.includes("persona briefs")) return "briefs";
  if (phase.includes("explorer agents")) return "explore";
  if (phase.includes("is researching")) return "research";
  if (phase.includes("reviewing the features")) return "positions";
  if (phase.includes("reacting to each other")) return "rebuttal";
  if (phase.includes("revising")) return "revise";
  if (phase.includes("ranking") || phase.includes("Analysing")) return "rank";
  return "other";
}

const leadLabel = (l: { name: string; title: string }) => l.name || l.title || "Lead";

function lastEvent(events: RunEvent[], names: string[], kinds?: RunEvent["kind"][]) {
  for (let i = events.length - 1; i >= 0; i--) {
    if (names.includes(events[i].agent) && (!kinds || kinds.includes(events[i].kind))) return events[i];
  }
  return undefined;
}

export function deriveAgents(run: Run, project: Project | null, dark = false): SceneAgent[] {
  const colors = dark ? PALETTE.dark : PALETTE.light;
  const DEVELOPER_COLOR = colors.developer;
  const SCEPTIC_COLOR = colors.sceptic;
  const running = run.status === "running";
  const now = step(run.phase);
  const round = run.rounds[run.rounds.length - 1];
  const finished: AgentState = run.status === "completed" ? "done" : "idle";

  const devWorking = running && (now === "explore" || now === "research" || now === "revise" || now === "rank");
  const explored = run.exploration?.length ?? 0;
  const devGeneric = now === "explore" ? `Explorer agents at work: ${explored} of 4 have proposed ideas` : now === "research" ? "Researching the market" : now === "revise" ? "Revising the feature list" : "Ranking the features";
  const developer: SceneAgent = {
    id: DEVELOPER_ID,
    name: "Developer team",
    subtitle: "Product research and ranking",
    role: "developer",
    color: DEVELOPER_COLOR,
    state: run.status === "failed" ? "error" : devWorking ? "working" : running ? "idle" : finished,
    text: now === "explore" && running
      ? devGeneric
      : devWorking
      ? (lastEvent(run.events.slice(-12), [DEVELOPER_ID], ["activity"])?.text ?? devGeneric)
      : (lastEvent(run.events, [DEVELOPER_ID], ["status"])?.text ?? (running ? "Waiting for the leads" : "")),
  };

  const leads: SceneAgent[] = (project?.leads ?? []).map((l, i) => {
    const label = leadLabel(l);
    const names = [label, `${label} (brief)`];
    const fb = round?.feedback.find((f) => f.leadId === l.id);
    const last = lastEvent(run.events, names);
    let state: AgentState = running ? "idle" : finished;
    let text = lastEvent(run.events, names, ["status"])?.text ?? (running ? "Waiting" : "");

    if (running && now === "briefs") {
      if (run.briefs?.[l.id]) state = "done";
      else {
        state = "working";
        text = last?.kind === "activity" ? last.text : "Being researched";
      }
    } else if (running && now === "positions") {
      if (fb) state = fb.error ? "error" : "done";
      else {
        state = "working";
        text = "Reviewing the features";
      }
    } else if (running && now === "rebuttal") {
      if (!fb || fb.error) state = "error";
      else if (fb.rebuttal) state = "done";
      else {
        state = "working";
        text = "Reading what the other leads said";
      }
    }
    if (last?.kind === "error" && state !== "working") {
      state = "error";
      text = last.text;
    }
    return { id: l.id, name: label, subtitle: [l.title !== label ? l.title : "", l.company].filter(Boolean).join(" · "), role: "lead", state, text, color: leadColor(i, dark) };
  });

  const others: SceneAgent[] = [];
  if (run.settings.sceptic ?? false) {
    const challenging = running && now === "sceptic";
    others.push({
      id: SCEPTIC_ID,
      name: "Sceptic agent",
      subtitle: "Challenges the ranking",
      role: "sceptic",
      color: SCEPTIC_COLOR,
      state: challenging ? "working" : run.critique ? "done" : running ? "idle" : finished,
      text: challenging ? "Looking for weak evidence" : (lastEvent(run.events, [SCEPTIC_ID], ["status"])?.text ?? (running ? "Waiting for the draft ranking" : "")),
    });
  }
  return [developer, ...others, ...leads];
}

export type PulseSpec = { from: string; to: string; color: string };

/** Messages to animate for one newly arrived event. */
export function pulsesFor(event: RunEvent, agents: SceneAgent[]): PulseSpec[] {
  if (event.kind !== "status") return [];
  const leads = agents.filter((a) => a.role === "lead");
  const lead = leads.find((a) => a.name === event.agent);
  const colorOf = (id: string) => agents.find((a) => a.id === id)?.color ?? "#888";
  if (event.agent === SCEPTIC_ID) return [{ from: SCEPTIC_ID, to: DEVELOPER_ID, color: colorOf(SCEPTIC_ID) }];
  if (event.agent === DEVELOPER_ID && /^Answered the sceptic/.test(event.text)) return [{ from: DEVELOPER_ID, to: SCEPTIC_ID, color: colorOf(DEVELOPER_ID) }];
  if (event.agent === DEVELOPER_ID && /^(Proposed|Revised)/.test(event.text)) {
    return leads.map((l) => ({ from: DEVELOPER_ID, to: l.id, color: colorOf(DEVELOPER_ID) }));
  }
  if (!lead) return [];
  if (/^(Gave feedback|Persona brief ready)/.test(event.text)) return [{ from: lead.id, to: DEVELOPER_ID, color: lead.color }];
  if (/^Revised or pushed back/.test(event.text)) {
    return leads.filter((l) => l.id !== lead.id).map((l) => ({ from: lead.id, to: l.id, color: lead.color }));
  }
  return [];
}

const EXPLORER_LENSES = [
  { id: "jobs", name: "Explorer: customer jobs" },
  { id: "competitors", name: "Explorer: competitive gaps" },
  { id: "capabilities", name: "Explorer: capability push" },
  { id: "contrarian", name: "Explorer: contrarian and adjacent" },
];

/** The agents inside the developer team: the lead developer, the explorers and the extra estimators. */
export function deriveTeam(run: Run, dark = false): TeamMember[] {
  const colors = dark ? PALETTE.dark : PALETTE.light;
  const running = run.status === "running";
  const now = step(run.phase);
  const finished: AgentState = run.status === "completed" ? "done" : "idle";
  const estimating = running && /independent estimates/.test(run.phase);
  const leadWorking = running && (now === "research" || now === "revise" || now === "rank" || estimating);

  const team: TeamMember[] = [
    { id: "lead-dev", name: "Lead developer", kind: "lead", color: colors.developer, state: run.status === "failed" ? "error" : leadWorking ? "working" : running ? "idle" : finished },
  ];
  if (run.settings.diverge || run.exploration?.length) {
    for (const lens of EXPLORER_LENSES) {
      const e = run.exploration?.find((x) => x.lens === lens.id);
      const state: AgentState = e ? (e.error ? "error" : "done") : running && now === "explore" ? "working" : running ? "idle" : finished;
      team.push({ id: `explorer-${lens.id}`, name: lens.name, kind: "explorer", color: colors.explorer, state });
    }
  }
  const k = Math.max(1, run.settings.estimateSamples ?? 1);
  for (let i = 2; i <= k; i++) {
    const state: AgentState = estimating ? "working" : run.draftRanking ? "done" : running ? "idle" : finished;
    team.push({ id: `estimator-${i}`, name: `Estimator ${i}`, kind: "estimator", color: colors.estimator, state });
  }
  return team;
}

import { z } from "zod";

// ---------- Project inputs ----------

export const BusinessSchema = z.object({
  name: z.string().min(1),
  website: z.string().default(""),
  industry: z.string().default(""),
  employees: z.string().default(""),
  description: z.string().min(1),
});
export type Business = z.infer<typeof BusinessSchema>;

export const LeadSchema = z.object({
  id: z.string(),
  name: z.string().default(""),
  title: z.string().default(""),
  company: z.string().default(""),
  industry: z.string().default(""),
  companySize: z.string().default(""),
  location: z.string().default(""),
  notes: z.string().default(""),
});
export type Lead = z.infer<typeof LeadSchema>;

export const MIN_MANUAL_LEADS = 5;

export const ProjectInputSchema = z.object({
  name: z.string().min(1),
  source: z.enum(["apollo", "manual"]),
  business: BusinessSchema,
  focusArea: z.string().default(""),
  extraContext: z.string().default(""),
  leads: z.array(LeadSchema),
});
export type ProjectInput = z.infer<typeof ProjectInputSchema>;

export type Project = ProjectInput & { id: string; createdAt: string };

/** Schema check plus the rules on leads, shared by create and update. */
export function validateProjectInput(body: unknown): { input: ProjectInput } | { error: string } {
  const parsed = ProjectInputSchema.safeParse(body);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid project" };
  const input = parsed.data;
  const min = input.source === "manual" ? MIN_MANUAL_LEADS : 1;
  if (input.leads.length < min) return { error: `Add at least ${min} lead${min > 1 ? "s" : ""}.` };
  if (input.leads.some((l) => !l.title.trim() && !l.notes.trim())) {
    return { error: "Every lead needs at least a job title or a description." };
  }
  if (new Set(input.leads.map((l) => l.id)).size !== input.leads.length) return { error: "Two leads share the same id." };
  return { input };
}

// ---------- Settings ----------

export const MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
] as const;

export const SettingsSchema = z.object({
  // "local": use the Claude Code login on this machine. "apiKey": use ANTHROPIC_API_KEY from .env.local.
  authMode: z.enum(["local", "apiKey"]).default("local"),
  developerModel: z.string().default("claude-opus-5-5"),
  leadModel: z.string().default("claude-opus-5-5"),
  rounds: z.number().int().min(1).max(5).default(2),
  concurrency: z.number().int().min(1).max(8).default(3),
  webResearch: z.boolean().default(true),
  // Research each lead's company and role before the feedback rounds (sales plugin skills).
  personaBriefs: z.boolean().default(true),
  // After giving their own view, leads see each other's positions and may revise.
  debate: z.boolean().default(true),
  // A sceptic agent challenges the draft ranking, and the developer agent answers before it is final.
  sceptic: z.boolean().default(true),
  // Reuse persona briefs saved from earlier runs of the same project when the lead has not changed.
  reuseBriefs: z.boolean().default(true),
  // Person-months the team can spend per quarter; used to lay the ranking out as a roadmap.
  teamCapacity: z.number().int().min(1).max(200).default(10),
  // Several explorer agents, each with a different lens, generate ideas before the developer agent shortlists them.
  diverge: z.boolean().default(true),
  // New, untested features the developer agent must add in every revision, so the list never freezes.
  wildcards: z.number().int().min(0).max(2).default(1),
  // Independent RICE estimates taken for the draft ranking; the median is used and the spread feeds the score ranges.
  estimateSamples: z.number().int().min(1).max(5).default(3),
});
export type Settings = z.infer<typeof SettingsSchema>;

// ---------- Agent outputs (also used as structured-output schemas) ----------

export const FeatureSchema = z.object({
  id: z.string().describe("Short stable id such as F1, F2. Keep the id when a feature survives a revision."),
  title: z.string(),
  description: z.string().describe("What the feature does, 2-4 sentences."),
  problem: z.string().describe("The customer problem it solves."),
  technical: z
    .string()
    .describe(
      "How it would work, for an engineer reading the title for the first time: the input data it uses, the method or " +
        "algorithm, what it outputs and where that appears in the product, what it builds on that already exists, and the " +
        "main technical risks or constraints. 3-6 short markdown bullets, concrete, no marketing.",
    ),
  targetUsers: z.string(),
  effort: z.enum(["S", "M", "L", "XL"]),
});
export type Feature = Omit<z.infer<typeof FeatureSchema>, "technical"> & {
  technical?: string; // missing in runs made before the field existed
  origins?: string[]; // explorer idea ids this feature came from (diverge phase)
};

// ---------- Diverge phase: explorer agents with different lenses ----------

export const ExplorerOutputSchema = z.object({
  notes: z.string().describe("What this lens revealed about the business and its customers, 2-5 sentences of plain text."),
  ideas: z
    .array(
      z.object({
        title: z.string(),
        description: z.string().describe("What it does, 2-3 sentences."),
        problem: z.string().describe("The customer problem it solves, and for whom."),
        effort: z.enum(["S", "M", "L", "XL"]),
        why: z.string().describe("Why this lens points to it: the evidence or reasoning, 1-2 sentences."),
      }),
    )
    .min(3)
    .max(6),
});
export type ExplorerOutput = z.infer<typeof ExplorerOutputSchema>;
export type ExplorerIdea = ExplorerOutput["ideas"][number] & { id: string };
export type Exploration = { lens: string; label: string; notes: string; ideas: ExplorerIdea[]; error?: string };

export const ConvergeOutputSchema = z.object({
  researchSummary: z
    .string()
    .describe("Markdown summary: market context, what competitors do, the gaps, what the explorers agreed and disagreed on, and sources. No title heading; the app adds one."),
  features: z
    .array(FeatureSchema.extend({ origins: z.array(z.string()).describe("Ids of the explorer ideas this feature comes from.") }))
    .min(4)
    .max(10),
  parked: z
    .array(z.object({ ideaId: z.string(), reason: z.string().describe("Why it was not shortlisted, one sentence.") }))
    .describe("Every explorer idea that is not part of a shortlisted feature."),
});
export type ParkedIdea = { ideaId: string; title: string; reason: string };

export const ResearchOutputSchema = z.object({
  researchSummary: z
    .string()
    .describe("Markdown summary of the research: market, competitors, gaps, sources consulted. No title heading; the app adds one."),
  features: z.array(FeatureSchema).min(4).max(10),
});
export type ResearchOutput = z.infer<typeof ResearchOutputSchema>;

export const PersonaBriefSchema = z.object({
  companyContext: z.string().describe("What the lead's company does and what is going on in its market, 2-4 sentences."),
  rolePriorities: z.array(z.string()).describe("What someone in this role is measured on and cares about."),
  likelyObjections: z.array(z.string()).describe("Objections this lead would plausibly raise to buying or adopting."),
  buyingRole: z.enum(["economic buyer", "champion", "user", "influencer", "blocker", "unknown"]),
  fit: z.enum(["strong", "medium", "weak"]).describe("How well this lead fits the business's ideal customer."),
  fitReason: z.string(),
});
export type PersonaBrief = z.infer<typeof PersonaBriefSchema>;

export const LeadFeedbackOutputSchema = z.object({
  items: z.array(
    z.object({
      featureId: z.string(),
      score: z.number().int().min(1).max(5).describe("1 = no value to me, 5 = I need this"),
      wouldUse: z.boolean(),
      comment: z.string().describe("First-person reaction, 1-3 sentences."),
      points: z
        .number()
        .int()
        .min(0)
        .max(10)
        .describe("Points from my 10-point budget spent on this feature. Across all features they add up to exactly 10; 0 for features I would not spend on."),
    }),
  ),
  missing: z.array(z.string()).describe("Things I would want that are not on the list."),
  overall: z.string().describe("First-person overall take, 2-4 sentences."),
  topPick: z.string().describe("The id of the single feature I would choose if only one could be built."),
  adoptionLikelihood: z
    .number()
    .int()
    .min(1)
    .max(5)
    .describe("If my top pick shipped, how likely I would be to buy or expand: 1 = very unlikely, 5 = very likely."),
  quote: z.string().describe("One sentence, in my own voice, that sums up my reaction."),
});
export type LeadFeedbackOutput = z.infer<typeof LeadFeedbackOutputSchema>;

export const RebuttalOutputSchema = z.object({
  revised: z
    .array(
      z.object({
        featureId: z.string(),
        score: z.number().int().min(1).max(5),
        comment: z.string().describe("Why I changed my score, or why I disagree with another lead on this feature."),
      }),
    )
    .describe("Only the features where I changed my mind or want to push back. Empty if my view stands."),
  reallocation: z
    .array(z.object({ featureId: z.string(), points: z.number().int().min(0).max(10) }))
    .describe("My full 10-point allocation, only if hearing the others changed how I would spend it. Empty if it stands."),
  closing: z.string().describe("First-person closing statement after hearing the others, 1-3 sentences."),
});
export type RebuttalOutput = z.infer<typeof RebuttalOutputSchema>;

export type LeadFeedback = LeadFeedbackOutput & { leadId: string; error?: string; rebuttal?: RebuttalOutput };

/** A lead's score per feature for a round, after any revision made in the rebuttal step. */
export function finalScores(fb: LeadFeedback): Map<string, number> {
  const scores = new Map(fb.items.map((i) => [i.featureId, i.score]));
  for (const r of fb.rebuttal?.revised ?? []) if (scores.has(r.featureId)) scores.set(r.featureId, r.score);
  return scores;
}

export const RevisionOutputSchema = z.object({
  features: z.array(FeatureSchema).min(3).max(10),
  changelog: z.string().describe("What changed versus the previous list and why, as short markdown bullets."),
  noteToLeads: z
    .string()
    .describe("Short message to the leads: what you changed based on their feedback and what you want them to weigh in on next."),
  wildcards: z.array(z.string()).describe("Ids of the wildcard features added in this revision. Empty if none were asked for."),
});
export type RevisionOutput = z.infer<typeof RevisionOutputSchema>;

export const POINT_BUDGET = 10;

/** A lead's 10-point budget per feature for a round, after any reallocation, scaled so it sums to the budget. */
export function finalPoints(fb: LeadFeedback): Map<string, number> {
  const known = new Set(fb.items.map((i) => i.featureId));
  const re = (fb.rebuttal?.reallocation ?? []).filter((x) => known.has(x.featureId));
  const raw: [string, number][] = re.length
    ? re.map((x) => [x.featureId, x.points])
    : fb.items.filter((i) => typeof i.points === "number").map((i) => [i.featureId, i.points]);
  const total = raw.reduce((a, [, p]) => a + p, 0);
  return new Map(total > 0 ? raw.map(([id, p]) => [id, (p / total) * POINT_BUDGET]) : []);
}

export const CritiqueSchema = z.object({
  challenges: z.array(
    z.object({
      featureId: z.string(),
      kind: z.enum(["rests on one lead", "thin lead data", "guessed estimate", "leads disagree", "ignored objection", "other"]),
      severity: z.enum(["high", "medium", "low"]),
      issue: z.string().describe("What is weak about this feature's position in the ranking, 1-3 sentences."),
      suggestion: z.string().describe("What should change: which input to move and in which direction, or what to validate first."),
    }),
  ),
  weakLeads: z
    .array(z.object({ lead: z.string(), reason: z.string() }))
    .describe("Leads whose feedback deserves less weight, for example hypothetical leads or ones simulated from one line of profile."),
  overall: z.string().describe("Markdown: how far the ranking as a whole can be trusted and what would change it most. No title heading; the app adds one."),
});
export type Critique = z.infer<typeof CritiqueSchema>;

// RICE inputs use the categories that vendor/claude-skills rice_prioritizer.py expects.
export const RankingOutputSchema = z.object({
  ranked: z.array(
    z.object({
      featureId: z.string(),
      reach: z.number().int().min(0).describe("Estimated customers or prospects of this business affected per quarter."),
      impact: z.enum(["massive", "high", "medium", "low", "minimal"]).describe("Impact per affected customer."),
      confidence: z.enum(["high", "medium", "low"]).describe("Confidence in the estimates; lower when leads disagreed."),
      effort: z.enum(["xs", "s", "m", "l", "xl"]).describe("xs = about 1 person-month, s = 3, m = 5, l = 8, xl = 13."),
      rationale: z.string(),
      champions: z.array(z.string()).describe("Names of leads who most wanted it."),
      concerns: z.string().describe("Main objections or risks raised. Empty string if none."),
      track: z
        .enum(["build", "validate", "park"])
        .describe("build: strong, consistent evidence; plan it. validate: promising but uncertain; test cheaply with real customers first. park: weak support."),
      experiment: z
        .string()
        .describe("For validate: the cheapest test with real customers that would settle it: what to show or ask, whom, and what result would move it to build. Empty string otherwise."),
    }),
  ),
  summary: z.string().describe("Markdown recommendation: what to build next and why. Start with the recommendation itself, not a title heading; the app adds one."),
});
export type RankingOutput = z.infer<typeof RankingOutputSchema>;

export const FinalRankingOutputSchema = RankingOutputSchema.extend({
  responseToCritique: z
    .string()
    .describe("Markdown: which of the sceptic's points you accepted and what you changed, and which you rejected and why."),
});

export type RankedFeature = RankingOutput["ranked"][number] & {
  rank: number;
  title: string;
  rice: number;
  avgLeadScore: number | null;
  firstChoiceShare: number; // 0-1, share of leads who picked it as their single top feature
  pointsShare: number | null; // 0-1, share of all leads' 10-point budgets spent on it
  draftRank: number | null; // rank before the sceptic's challenge
  quarter: number | null; // quarter it lands in given team capacity
  // Uncertainty (older runs lack these). The ranking is ordered by riceLow.
  riceLow?: number; // 10th percentile across resampled leads and the independent estimates
  riceHigh?: number; // 90th percentile
  rankLow?: number; // best likely rank
  rankHigh?: number; // worst likely rank
  pTop?: number; // share of resamples in which it is in the top 3
  leadLow?: number | null; // likely range of the mean lead score
  leadHigh?: number | null;
  estimateRice?: number[]; // RICE from each independent estimate of the draft ranking
};

export type RunInsights = {
  scoredBy: "rice_prioritizer.py" | "built-in";
  quickWins: string[]; // feature ids
  bigBets: string[];
  totalEffortMonths: number;
  meanAdoption: number | null;
  themes: { name: string; count: number }[];
  sentiment: { positive: number; neutral: number; negative: number } | null;
  painPoints: string[];
  requests: string[];
};

// ---------- Notes from the person watching a run ----------

export const NoteBriefSchema = z.object({
  interpretation: z.string().describe("One or two sentences: what the product owner means, in plain words, with the context they left implicit filled in."),
  forDeveloper: z
    .string()
    .describe("The guidance restated for the developer agent as a clear instruction with the needed context. Empty string if nothing here concerns the developer agent."),
  forLeads: z
    .string()
    .describe("Only what should be put to the leads, as a neutral question or a piece of information that does not push them towards an answer. Empty string if nothing should reach the leads."),
});
export type NoteBrief = z.infer<typeof NoteBriefSchema>;

export type RunNote = {
  id: string;
  ts: string;
  text: string; // what the person typed
  status: "processing" | "ready" | "failed";
  brief?: NoteBrief; // the liaison agent's restatement
  error?: string;
  usedIn: string[]; // steps that have received it so far
};

// ---------- Runs ----------

export type RunEvent = {
  ts: string;
  agent: string; // "developer", a lead name, or "system"
  kind: "status" | "activity" | "error";
  text: string;
};

export type RunRound = {
  round: number;
  features: Feature[];
  noteToLeads?: string;
  changelog?: string;
  wildcards?: string[]; // ids of features added as wildcards in this round
  feedback: LeadFeedback[];
};

export type Run = {
  id: string;
  projectId: string;
  status: "running" | "completed" | "failed" | "cancelled";
  phase: string;
  settings: Settings;
  createdAt: string;
  finishedAt?: string;
  research?: string;
  exploration?: Exploration[]; // diverge phase, one entry per lens
  parked?: ParkedIdea[]; // explorer ideas not shortlisted; the pool wildcards can come from
  estimates?: RankingOutput["ranked"][]; // the independent draft estimates
  briefs?: Record<string, PersonaBrief>; // by lead id
  rounds: RunRound[];
  insights?: RunInsights;
  draftRanking?: RankingOutput["ranked"]; // the developer agent's inputs before the sceptic's challenge
  critique?: Critique;
  critiqueResponse?: string;
  notes?: RunNote[];
  ranking?: RankedFeature[];
  summary?: string;
  costUsd: number;
  error?: string;
  events: RunEvent[];
};

// types.ts — client-safe shapes for the /local/review queue (the review.json / override-file contract).
// No fs, no node imports: the page, the reducers and the server all share these.

export type Tier = "MAJOR" | "MINOR";
export type Verdict = "ACCEPT" | "ACCEPT-minor" | "HOLD" | "FAILED";
export type LngLatPos = [number, number];
export type Corners = [LngLatPos, LngLatPos, LngLatPos, LngLatPos];

export interface ReviewCandidate {
  id: string;
  source: string;
  geometry: GeoJSON.Polygon;
  metrics: Record<string, unknown>;
}

export interface ReviewItem {
  id: string;
  hole: number;
  kind: string;
  codes: string[];
  tier: Tier;
  vendorPoints: Record<string, LngLatPos>;
  defaultCandidate: string | null;
  candidates: ReviewCandidate[];
  /** `false` = a person cannot decide this item (a pipeline fault). Absent = decidable. */
  decidable?: boolean;
}

export interface ImageLayer {
  file: string;
  /** top-left, top-right, bottom-right, bottom-left (a maplibre `image` source order) */
  corners: Corners;
  year: number | null;
}

export interface ReviewLayers {
  aerial: ImageLayer | null;
  hillshade: ImageLayer | null;
  osm: { file: string } | null;
  /** Other years of the aerial, newest first (max 4). Files are exactly aerial_<year>.jpg. Possibly empty. */
  aerialAlt: ImageLayer[];
}

export type LayerName = "aerial" | "hillshade" | "osm";
export const LAYER_NAMES: readonly LayerName[] = ["aerial", "hillshade", "osm"];

export interface ReviewDoc {
  schema: 1;
  courseKey: string;
  courseName: string;
  state: string;
  verdict: Verdict;
  needsReview: boolean;
  layers: ReviewLayers;
  items: ReviewItem[];
}

export type DecisionAction = "choose" | "redraw" | "accept" | "reject";
export const DECISION_ACTIONS: readonly DecisionAction[] = ["choose", "redraw", "accept", "reject"];

export interface Decision {
  itemId: string;
  hole: number;
  action: DecisionAction;
  candidateId: string | null;
  geometry: GeoJSON.Polygon | null;
  /** Redraw only: the older aerial year the polygon was traced on. Omitted when traced on the current image. */
  imageYear?: number;
  note: string;
  at: string;
}

/** A stored decision that no longer fits the pack (item, candidate or hole gone). Kept forever, never applied. */
export type OrphanedDecision = Record<string, unknown> & { reason: string };

export interface OverrideDoc {
  schema: 1;
  courseKey: string;
  /** Integer revision; a PUT must send the rev it loaded (409 on mismatch). */
  rev: number;
  updatedAt: string | null;
  decisions: Decision[];
  orphaned: OrphanedDecision[];
  courseApproved: boolean;
  approvedAt: string | null;
}

export type Result<T> = { ok: true; value: T; warnings: string[] } | { ok: false; error: string };

export interface QueueRow {
  key: string;
  name: string;
  state: string;
  verdict: string;
  needsReview: boolean;
  approved: boolean;
  totalItems: number;
  openItems: number;
  decidedItems: number;
  /** Items nobody can decide here (`decidable: false`); they never block approval. */
  heldItems: number;
  /** Highest tier among the OPEN items (null when none are open). */
  topTier: Tier | null;
  /** Set when the pack could not be read; the row is listed last with the message. */
  error: string | null;
}

export type QcTier = "FAIL" | "MAJOR" | "MINOR" | "INFO";

export interface QcFinding {
  code: string | null;
  tier: QcTier;
  hole: number | null;
  value: number | null;
  threshold: number | [number, number] | null;
  evidence: string;
}

export interface QcSummary {
  verdict: string | null;
  findingCount: number;
  findings: QcFinding[];
}

export interface CoursePayload {
  review: ReviewDoc;
  warnings: string[];
  qc: QcSummary | null;
  course: unknown;
  /** null when the override file is unreadable; see overridesError. */
  overrides: OverrideDoc | null;
  overridesError: string | null;
  overridesWarnings: string[];
}

// addText.ts — pure and client-safe (no node, no config imports): the plain sentences and input checks of the "Add courses" dialog.

import type { AddedCourse, AddResponse, BulkResponse, NotAddedCourse } from "./types";

export const MAX_PICK = 10;
export const UP_TO = "Up to 10 at a time.";
export const USE_RUN_LIST = "Use Run the list… to run them.";
export const ADDING_TEXT = "Checking and adding… this takes about 10 seconds.";
export const NO_COURSE_FOUND = "No course found.";
export const DEGRADED_TEXT = "can run, with gaps";

const QUERY_BAD_CHARS = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/;

/** A sentence when the search text is not allowed (2 to 80 characters after trim, no control characters, no leading -). */
export function queryProblem(q: string): string | null {
  const t = q.trim();
  if (t.length < 2 || t.length > 80) return "Type 2 to 80 characters.";
  if (QUERY_BAD_CHARS.test(t)) return "The search text has a character that is not allowed.";
  return t.startsWith("-") ? "The search text cannot start with a dash." : null;
}

/** A sentence when the state is given and is not two capital letters; "" means no state. */
export const stateProblem = (s: string): string | null => (s === "" || /^[A-Z]{2}$/.test(s) ? null : "The state is two capital letters, like NV.");

export const FILTER_NEEDED = "Type a name or choose a state.";

/** A sentence when the name and state together are not allowed: a state alone is enough, a non-empty name follows `queryProblem`. */
export function filterProblem(query: string | undefined, state: string | undefined): string | null {
  const stateBad = state !== undefined && !/^[A-Z]{2}$/.test(state) ? "The state is two capital letters, like NV." : null;
  if ((query ?? "").trim() === "") return state === undefined ? FILTER_NEEDED : stateBad;
  return queryProblem(query ?? "") ?? stateBad;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "Add 1 course" / "Add 3 courses". */
export const addLabel = (n: number): string => `Add ${plural(n, "course", "courses")}`;

/** "Showing n of total", only when the list is cut. */
export const showingText = (n: number, total: number): string | null => (total > n ? `Showing ${n} of ${total}` : null);

export const addedLine = (n: number): string => `Added ${n}.`;
export const alreadyLine = (n: number): string | null => (n > 0 ? `Already in the list: ${n}.` : null);
export const flagsText = (flags: string[]): string | null => (flags.length > 0 ? flags.join(", ") : null);

const REASONS: Record<string, string> = {
  NO_COORDS: "no seed points", COORD_BLANK: "a seed point is blank", COORD_ZERO: "a seed point is zero", COORD_RANGE: "a seed point is out of range",
  HOLE_UNSEEDABLE: "a hole has no usable seed points", FAR_POINT: "a seed point lies far from the course", HOLE_COUNT_ODD: "unusual number of holes",
};

/** A line of the result view; `small` is the flag names, drawn small after the text. */
export interface ResultLine {
  text: string;
  small: string | null;
}

/** One line per course that was not added: its name (from the search results, else "1 course") and the reason in plain words. Never a key. */
export function notAddedRows(items: NotAddedCourse[], names: ReadonlyMap<string, string | null>): ResultLine[] {
  return items.map((i) => {
    const reasons = i.flags.flatMap((f) => (Object.hasOwn(REASONS, f) ? [REASONS[f]] : []));
    const name = names.get(i.key) ?? "1 course";
    return { text: `Not added (cannot run yet): ${name}${reasons.length > 0 ? ` — ${reasons.join(", ")}` : ""}`, small: flagsText(i.flags) };
  });
}

/** An added course as one text: name, then the place after a dash. */
export const addedRowText = (c: AddedCourse): string => `${c.name ?? "Name not known"}${c.place ? ` — ${c.place}` : ""}`;

/** The lines of the result view, in order. "Use Run the list…" only when something was added; the per-course rows are drawn by the dialog. */
export function resultLines(r: AddResponse, names: ReadonlyMap<string, string | null>): ResultLine[] {
  const plain = (text: string | null): ResultLine[] => (text === null ? [] : [{ text, small: null }]);
  return [...plain(addedLine(r.added.length)), ...plain(alreadyLine(r.already)), ...notAddedRows(r.notAdded, names), ...(r.added.length > 0 ? plain(USE_RUN_LIST) : [])];
}

// ---- bulk add -------------------------------------------------------------------------------------

export const ADD_ALL_LABEL = "Add all that match…";
export const BULK_WAIT_TEXT = "Checking the matching courses… this takes about 10 seconds.";

const courses = (n: number): string => plural(n, "course", "courses");

/** The lines of the preview panel (matches the tool's 500 cap). The confirm button and the sample list are drawn by the dialog. */
export function bulkPreviewLines(p: BulkResponse): string[] {
  return [
    p.matched === 1 ? "1 course matches." : `${p.matched} courses match.`,
    ...(p.already > 0 ? [`${p.already} already in the list.`] : []),
    ...(p.cannotRun > 0 ? [`${p.cannotRun} cannot run yet.`] : []),
    p.add === 0 ? "Nothing to add." : `This adds ${courses(p.add)}.`,
    ...(p.remaining > 0 ? [`At most 500 are added at a time. ${p.remaining} more will remain; use ${ADD_ALL_LABEL} again for them.`] : []),
  ];
}

/** "and X more" under the sample, only when the sample is shorter than what will be added. */
export const sampleMoreLine = (add: number, shown: number): string | null => (add > shown ? `and ${add - shown} more` : null);

/** A sample course as one text: name, then the place after a dash. Never a key. */
export const sampleRowText = (c: { name: string | null; place: string | null }): string => `${c.name ?? "Name not known"}${c.place ? ` — ${c.place}` : ""}`;

/** The lines of the bulk result, in order. "Use Run the list…" only when something was added. */
export function bulkResultLines(r: BulkResponse): string[] {
  return [
    addedLine(r.add),
    ...(r.already > 0 ? [`Already in the list: ${r.already}.`] : []),
    ...(r.cannotRun > 0 ? [`Not added (cannot run yet): ${r.cannotRun}.`] : []),
    ...(r.remaining > 0 ? [`${r.remaining} more match this filter. Add again for them.`] : []),
    ...(r.add > 0 ? [USE_RUN_LIST] : []),
  ];
}

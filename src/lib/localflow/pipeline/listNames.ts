// listNames.ts — pure: the names file written by worklist_tool.py next to a work list (`<list>.names.json`):
//   {"names":1,"courses":{"<key>":{"name":"...","city":"...","state":"XX"}}}
// HOSTILE data: only the exact shape is read; a key must be a valid course key AND a key of the work list; each name goes through `cleanName`.
// `city` and `state` are ignored for now. Anything malformed gives an empty map, never a throw.

import { isValidCourseKey } from "@/lib/localflow/config";
import { cleanName, isObj } from "./plan";

/** The names file of a work list: the list's path + ".names.json" (the same rule as worklist_tool.py). */
export const namesFileOf = (worklistPath: string): string => `${worklistPath}.names.json`;

/** key -> display name, for entries that pass every check; empty for anything but the exact shape. */
/** `pre` runs on the raw name text BEFORE `cleanName` cuts it (the server hides vendor ids there, so a cut cannot leave a piece of one). */
export function parseListNames(text: string, isListKey: (key: string) => boolean, pre: (raw: string) => string = (t) => t): Map<string, string> {
  const out = new Map<string, string>();
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return out;
  }
  if (!isObj(v) || v.names !== 1 || !isObj(v.courses)) return out;
  for (const [key, e] of Object.entries(v.courses)) {
    if (!isValidCourseKey(key) || !isListKey(key) || !isObj(e)) continue;
    const name = cleanName(typeof e.name === "string" ? pre(e.name) : e.name);
    if (typeof name === "string") out.set(key, name);
  }
  return out;
}

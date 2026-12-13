// redact.ts — pure: hide vendor ids (and the values of the id flags) in log text.

export const HIDDEN = "<id hidden>";
const MIN_ID_LENGTH = 4;
// --flag VALUE, --flag=VALUE, and the printed-list form ['--flag', 'VALUE'].
const FLAG_VALUE = /(--(?:golfapi-course-id|id-secret))(['"]?(?:\s*,\s*|\s+|=)['"]?)([^\s'",\]]+)/g;

/** Replace every occurrence of each id (ids under 4 characters are ignored) and the values after the id flags. */
export function redactIds(text: string, ids: Iterable<string>): string {
  const usable = [...new Set([...ids].filter((id) => id.length >= MIN_ID_LENGTH))].sort((a, b) => b.length - a.length);
  const flagged = text.replace(FLAG_VALUE, (_m, flag: string, sep: string) => `${flag}${sep}${HIDDEN}`);
  return usable.reduce((t, id) => t.split(id).join(HIDDEN), flagged);
}

const TOKEN = /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/;
export const LONG_DIGIT_RUN = /\d{5}/;

/** The value when it is a plain label (letters first, at most 64 characters, no run of 5 or more digits); else null. */
export function safeToken(value: unknown): string | null {
  return typeof value === "string" && TOKEN.test(value) && !LONG_DIGIT_RUN.test(value) ? value : null;
}

const SHORT_MAX = 3;
const escapeRe = (v: string): string => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replace each value with the hidden marker. A value of 4 or more characters is hidden anywhere; a value of 1 to 3 characters only as a whole token
 *  (not inside a longer run of letters or digits), so a short bucket or profile name does not garble ordinary words. Longest first; empty values are ignored. */
export function redactValues(text: string, values: Iterable<string>): string {
  const usable = [...new Set([...values].filter((v) => v !== ""))].sort((a, b) => b.length - a.length);
  return usable.reduce((t, v) => (v.length > SHORT_MAX ? t.split(v).join(HIDDEN) : t.replace(new RegExp(`(?<![A-Za-z0-9])${escapeRe(v)}(?![A-Za-z0-9])`, "g"), HIDDEN)), text);
}

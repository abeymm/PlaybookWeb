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

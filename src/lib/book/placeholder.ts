/** True for an owner placeholder: the whole string is wrapped in [square brackets]. Placeholders stay in copy for developers and are never shown to buyers. */
export function isPlaceholder(text: string): boolean {
  const t = text.trim();
  return t.length >= 2 && t.startsWith("[") && t.endsWith("]");
}

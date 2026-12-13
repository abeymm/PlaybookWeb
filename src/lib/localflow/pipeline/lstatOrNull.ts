// lstatOrNull.ts — SERVER-ONLY: `fs.lstatSync` that answers null instead of throwing (a link is described, never followed).

import fs from "node:fs";

export function lstatOrNull(p: string): fs.Stats | null {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
}

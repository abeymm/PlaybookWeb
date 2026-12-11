// _body.ts — the body rules the pipeline write routes share: at most 1 KB, read in chunks and stopped over the limit.
import { NextResponse } from "next/server";
import type { ControlError } from "@/lib/localflow/pipeline/types";

export const MAX_BODY_BYTES = 1024;
export const bad = (error: string, status: number): NextResponse => NextResponse.json({ error, detail: null } satisfies ControlError, { status });

/** The body text, read in chunks and stopped once it is over the limit (null then); a lying content-length cannot get past this. */
export async function readCapped(req: Request): Promise<string | null> {
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

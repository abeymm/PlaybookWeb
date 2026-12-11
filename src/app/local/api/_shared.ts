// _shared.ts — the two checks every /local handler runs first: the dev-only, localhost-only gate and the
// course-key shape (which also keeps the key out of path traversal).

import { NextResponse } from "next/server";
import { isLocalFlowEnabled, isValidCourseKey } from "@/lib/localflow/config";

export const runtime = "nodejs";

/** True when the Host is localhost/127.0.0.1 (any port) and any Origin names that same host. */
export function isLocalRequest(req: Request): boolean {
  const host = req.headers.get("host");
  if (!host) return false;
  const hostname = host.replace(/:\d+$/, "").toLowerCase();
  if (hostname !== "localhost" && hostname !== "127.0.0.1") return false;
  const origin = req.headers.get("origin");
  if (origin === null) return true;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export function gate(req: Request): NextResponse | null {
  if (!isLocalFlowEnabled()) {
    return NextResponse.json({ error: "the local flow is only available under `next dev`" }, { status: 404 });
  }
  if (!isLocalRequest(req)) {
    return NextResponse.json({ error: "/local/api only answers same-origin requests from localhost" }, { status: 403 });
  }
  return null;
}

/** gate() for a handler that changes something: POST only, an Origin that is present and equals Host, a JSON body type. */
export function writeGate(req: Request): NextResponse | null {
  const blocked = gate(req);
  if (blocked) return blocked;
  if (req.method !== "POST") return NextResponse.json({ error: "POST only" }, { status: 405 });
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  let sameOrigin = false;
  try {
    sameOrigin = origin !== null && host !== null && new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    sameOrigin = false;
  }
  if (!sameOrigin) return NextResponse.json({ error: "a same-origin request is required" }, { status: 403 });
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "content type must be application/json" }, { status: 415 });
  }
  return null;
}

export function badKey(key: string): NextResponse | null {
  if (!isValidCourseKey(key)) {
    return NextResponse.json({ error: `invalid course key '${key}'` }, { status: 400 });
  }
  return null;
}

export type KeyParams = { params: Promise<{ key: string }> };

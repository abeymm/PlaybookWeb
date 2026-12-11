import { describe, it, expect } from "vitest";
import { parseLedger } from "../ledger";
import { K1, K2, V1, V2, ledgerRow } from "./helpers";

const line = (o: Record<string, unknown>) => JSON.stringify(o);

describe("parseLedger", () => {
  it("parses rows and keeps the vendor id out of them", () => {
    const { rows, vendorIds } = parseLedger(line(ledgerRow(K1)) + "\n");
    expect(rows).toEqual([{ key: K1, attempt: 1, started: expect.any(String), ended: expect.any(String), seconds: 600, status: "ok", failureClass: null }]);
    expect(JSON.stringify(rows)).not.toContain(V1);
    expect(vendorIds.get(K1)).toBe(V1);
  });
  it("skips blank, broken and half-written last lines without throwing", () => {
    const text = [line(ledgerRow(K1)), "", "not json", line(ledgerRow(K2, { golfapiId: V2 })), '{"key":"' + K1 + '","att'].join("\n");
    const { rows } = parseLedger(text);
    expect(rows.map((r) => r.key)).toEqual([K1, K2]);
  });
  it("skips rows without a valid key or status", () => {
    const text = [line(ledgerRow("bad key")), line(ledgerRow(K1, { status: undefined })), line(ledgerRow(K1, { status: 5 })), JSON.stringify([1])].join("\n");
    expect(parseLedger(text).rows).toEqual([]);
  });
  it("keeps unknown status and failureClass strings", () => {
    const { rows } = parseLedger(line(ledgerRow(K1, { status: "weird", failureClass: "x-y" })));
    expect(rows[0]).toMatchObject({ status: "weird", failureClass: "x-y" });
  });
  it("keeps file order, tolerates missing optional fields", () => {
    const { rows } = parseLedger(line({ key: K1, status: "failed" }) + "\n" + line({ key: K1, status: "ok", attempt: 2 }));
    expect(rows.map((r) => r.status)).toEqual(["failed", "ok"]);
    expect(rows[0]).toMatchObject({ attempt: 0, started: null, ended: null, seconds: null, failureClass: null });
  });
  it("records no vendor id when absent", () => {
    expect(parseLedger(line({ key: K1, status: "ok" })).vendorIds.size).toBe(0);
  });
});

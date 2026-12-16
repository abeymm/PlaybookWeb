// Fix round for the drive option: hiding of the drive folder, the folder rules of the driver, the fetch-only refusal and the dialog helpers.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { driveBlocker, driveState } from "../control";
import { consoleHidden } from "../controlServer";
import { DRIVE_COPY_HINT, DRIVE_HINT, DRIVE_INVALID, driveBoxDisabled, showDriveCopyHint } from "../newRunText";
import { redactValues } from "../redact";
import { driverRefusalText, FETCH_ONLY_DRIVE_REASON, FETCH_ONLY_REASON } from "../rerunText";

const ROOT = "/Volumes/Golf Drive/folder";
const hide = (text: string, env: Record<string, string | undefined>): string => redactValues(text, consoleHidden(env));

describe("consoleHidden for the drive folder (W1)", () => {
  it("keeps the driver's refusal sentence readable", () => {
    const s = "--drive-root refused: the drive folder has an empty or relative path segment";
    expect(hide(s, { PLAYBOOK_DRIVE_ROOT: ROOT })).toBe(s);
  });
  it("hides the whole path, the path without its trailing slash and the real path", () => {
    expect(hide(`bad ${ROOT}/ here`, { PLAYBOOK_DRIVE_ROOT: `${ROOT}/` })).not.toContain("Golf Drive");
    expect(hide(`bad ${ROOT} here`, { PLAYBOOK_DRIVE_ROOT: `${ROOT}/` })).not.toContain("Golf Drive");
    expect(hide(`bad ${ROOT}/ here`, { PLAYBOOK_DRIVE_ROOT: ROOT })).not.toContain("Golf Drive");
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "drivefix-"));
    const target = path.join(base, "RealTargetFolder");
    fs.mkdirSync(target);
    const link = path.join(base, "linkname");
    fs.symlinkSync(target, link);
    const real = fs.realpathSync(link);
    const out = hide(`seen ${real} and ${link}`, { PLAYBOOK_DRIVE_ROOT: link });
    expect(out).not.toContain(real);
    expect(out).not.toContain(link);
  });
  it("does not hide single path pieces", () => {
    const h = consoleHidden({ PLAYBOOK_DRIVE_ROOT: ROOT });
    expect(h).not.toContain("folder");
    expect(h).not.toContain("Volumes");
    expect(h).toContain(ROOT);
  });
});

describe("driveState mirrors the driver's folder rules (W2)", () => {
  const isDir = (): boolean => true;
  it.each([
    ["relative", "Volumes/x"], ["backslash", "/Volumes/a\\b"], ["double quote", '/Volumes/a"b'], ["single quote", "/Volumes/a'b"],
    ["newline", "/Volumes/a\nb"], ["tab", "/Volumes/a\tb"], ["delete char", "/Volumes/a\x7fb"], ["dot segment", "/Volumes/./x"], ["dotdot segment", "/Volumes/../x"],
    ["empty segment", "/Volumes//x"], ["only slashes", "///"], ["root", "/"],
  ])("%s is invalid", (_n, v) => {
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: v }, isDir)).toBe("invalid");
  });
  it("an empty or missing value is unset", () => {
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: "" }, isDir)).toBe("unset");
    expect(driveState({}, isDir)).toBe("unset");
  });
  it("a trailing slash is stripped, as the driver does", () => {
    const seen: string[] = [];
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: "/Volumes/Name/folder/" }, (p) => (seen.push(p), true))).toBe("ready");
    expect(seen).toEqual(["/Volumes/Name/folder"]);
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: "/Volumes/Name/folder//" }, isDir)).toBe("ready");
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: "/Volumes/Name/a//" }, isDir)).toBe("ready");
  });
  it("a normal folder that exists is ready; one that does not is missing", () => {
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: "/Volumes/Name/folder" }, isDir)).toBe("ready");
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: "/Volumes/Name/folder" }, () => false)).toBe("missing");
  });
  it("the blocker and the hint for invalid", () => {
    const s = "The drive folder set where the console was started is not a usable folder path.";
    expect(DRIVE_INVALID).toBe(s);
    expect(driveBlocker("invalid")).toBe(s);
    expect(DRIVE_HINT.invalid).toBe(s);
  });
});

describe("the driver's fetch-only refusal (W3)", () => {
  it("push root keeps its sentence", () => {
    expect(driverRefusalText("batch_us refused: --push-root is not possible with a fetch-only pass (--stages seed): no course is finished by it\n", false)).toBe(FETCH_ONLY_REASON);
  });
  it("drive root gets the move sentence", () => {
    const line = "batch_us refused: --drive-root is not possible with a fetch-only pass (--stages seed): no course is finished by it";
    expect(driverRefusalText(`${line}\n`, true)).toBe(FETCH_ONLY_DRIVE_REASON);
    expect(FETCH_ONLY_DRIVE_REASON).toBe("This run only fetches source files, so it cannot move courses to the drive. Start it without the drive.");
  });
});

describe("dialog helpers (W4, W5)", () => {
  const off = { upload: false, removeLocal: false, drive: false };
  const on = { upload: false, removeLocal: false, drive: true };
  it("the drive box is disabled only when the drive is not ready and the box is not ticked", () => {
    expect(driveBoxDisabled(off, false, false)).toBe(true);
    expect(driveBoxDisabled(on, false, false)).toBe(false);
    expect(driveBoxDisabled(off, true, false)).toBe(false);
  });
  it("the drive box stays disabled while busy or when the upload is ticked", () => {
    expect(driveBoxDisabled(on, true, true)).toBe(true);
    expect(driveBoxDisabled({ ...off, upload: true }, true, false)).toBe(true);
  });
  it("the copy hint shows only for a drive template with a drive that is not ready", () => {
    expect(showDriveCopyHint(true, false)).toBe(true);
    expect(showDriveCopyHint(true, true)).toBe(false);
    expect(showDriveCopyHint(false, false)).toBe(false);
    expect(DRIVE_COPY_HINT).toBe("The copied run moved courses to a drive, but the drive is not ready. This run would keep its files on this Mac.");
  });
});

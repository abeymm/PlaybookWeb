import { describe, it, expect } from "vitest";
import { headerReviewQueueHref, courseLoadMessage, reviewRunLabel, reviewApiCourse, reviewApiQueue, reviewCoursePage, reviewQueuePage } from "../urls";

const KEY = "11111111-1111-4111-8111-111111111111";

describe("review URL helper", () => {
  it("queue page", () => {
    expect(reviewQueuePage()).toBe("/local/review");
    expect(reviewQueuePage(undefined)).toBe("/local/review");
    expect(reviewQueuePage("a")).toBe("/local/review?run=a");
    expect(reviewQueuePage("a/b")).toBe("/local/review?run=a%2Fb");
  });
  it("course page", () => {
    expect(reviewCoursePage(KEY)).toBe(`/local/review/${KEY}`);
    expect(reviewCoursePage(KEY, "a/b")).toBe(`/local/review/${KEY}?run=a%2Fb`);
  });
  it("queue API", () => {
    expect(reviewApiQueue()).toBe("/local/api/review/queue");
    expect(reviewApiQueue("a/b")).toBe("/local/api/review/queue?run=a%2Fb");
  });
  it("course API, with and without a sub-path", () => {
    expect(reviewApiCourse(KEY)).toBe(`/local/api/review/course/${KEY}`);
    expect(reviewApiCourse(KEY, "a/b")).toBe(`/local/api/review/course/${KEY}?run=a%2Fb`);
    expect(reviewApiCourse(KEY, undefined, "/overrides")).toBe(`/local/api/review/course/${KEY}/overrides`);
    expect(reviewApiCourse(KEY, "a/b", "/layer/aerial")).toBe(`/local/api/review/course/${KEY}/layer/aerial?run=a%2Fb`);
  });
  it("encodes a course key as before", () => {
    expect(reviewCoursePage("a b")).toBe("/local/review/a%20b");
    expect(reviewApiCourse("a b")).toBe("/local/api/review/course/a%20b");
  });
  it("run label", () => {
    expect(reviewRunLabel("a/b")).toBe("Run: a/b");
    expect(reviewRunLabel()).toBe("Run: none chosen. This page reads the fixed review folder.");
  });
  it("course load message: 404 hides the server text (it holds a disk path)", () => {
    const NO_PACK = "This course has no review pack, so there is nothing to review here.";
    expect(courseLoadMessage(404, "no review.json at /Users/x/y")).toBe(NO_PACK);
    expect(courseLoadMessage(404, "no such run")).toBe("no such run");
    expect(courseLoadMessage(400, "bad key")).toBe("bad key");
    expect(courseLoadMessage(500, undefined)).toBe("HTTP 500");
  });
});

describe("headerReviewQueueHref", () => {
  const PLAIN = "/local/review";
  it("board: shown run wins, then a valid address run, else plain", () => {
    expect(headerReviewQueueHref("/local/pipeline", "sim/up1", "a")).toBe("/local/review?run=a");
    expect(headerReviewQueueHref("/local/pipeline", "sim", null)).toBe("/local/review?run=sim");
    expect(headerReviewQueueHref("/local/pipeline", null, null)).toBe(PLAIN);
    expect(headerReviewQueueHref("/local/pipeline", null, "a/b")).toBe("/local/review?run=a%2Fb");
  });
  it("board: an invalid shown run falls back to a valid address run", () => {
    expect(headerReviewQueueHref("/local/pipeline", "ok", "../us")).toBe("/local/review?run=ok");
  });
  it("course page of the console and review pages use the address run only", () => {
    expect(headerReviewQueueHref("/local/pipeline/course/x", "a/b", "other")).toBe("/local/review?run=a%2Fb");
    expect(headerReviewQueueHref("/local/pipeline/course/x", null, "other")).toBe(PLAIN);
    expect(headerReviewQueueHref("/local/review", "r1", "other")).toBe("/local/review?run=r1");
    expect(headerReviewQueueHref("/local/review/" + KEY, "r1", null)).toBe("/local/review?run=r1");
    expect(headerReviewQueueHref("/local/review", null, "other")).toBe(PLAIN);
  });
  it("bad run shapes give the plain link on every kind of path", () => {
    const paths = ["/local/pipeline", "/local/pipeline/course/x", "/local/review", "/local/review/" + KEY];
    for (const bad of ["", "../us", "/Users", "a/b/c", "a//b"]) {
      for (const p of paths) {
        expect(headerReviewQueueHref(p, bad, null)).toBe(PLAIN);
        expect(headerReviewQueueHref(p, null, bad)).toBe(PLAIN);
      }
    }
  });
  it("other paths give the plain link even with a valid run", () => {
    for (const p of [null, "/local", "/local/course/x", "/local/pipelinex", "/local/reviewer"]) {
      expect(headerReviewQueueHref(p, "a", "b")).toBe(PLAIN);
    }
  });
});

import { describe, expect, it } from "vitest";
import {
  actionsFor,
  buildAnswersValidator,
  canApply,
  estimateWait,
  formatWait,
  maskName,
  maskPhone,
  movingAverage,
  normalizePhone,
  normalizeShortCode,
  generateBranchShortCode,
  generatePublicSlug,
  remainingSec,
} from "./index";

describe("token state machine", () => {
  it("allows only valid transitions", () => {
    expect(canApply("call", "WAITING")).toBe(true);
    expect(canApply("complete", "WAITING")).toBe(false); // can't complete a waiting token
    expect(canApply("complete", "SERVING")).toBe(true);
    expect(canApply("start", "SERVING")).toBe(false);
    expect(canApply("rejoin", "NO_SHOW")).toBe(true);
    expect(canApply("cancel", "COMPLETED")).toBe(false);
  });

  it("final states have no actions", () => {
    expect(actionsFor("COMPLETED")).toEqual([]);
    expect(actionsFor("CANCELLED")).toEqual([]);
    expect(actionsFor("CALLED").sort()).toEqual(["cancel", "noShow", "recall", "skip", "start"]);
  });
});

describe("wait estimate", () => {
  it("matches the MVP formula from the guide: 6 ahead, 2 counters, 8 min -> 24 min", () => {
    const e = estimateWait({ ahead: 6, servers: 2, avgServiceSec: 480 })!;
    expect(e.sec).toBe(24 * 60);
  });

  it("adds the remaining time of people being served now", () => {
    const e = estimateWait({ ahead: 2, servers: 1, avgServiceSec: 600, inProgressRemainingSec: [300] })!;
    expect(e.sec).toBe(2 * 600 + 300);
  });

  it("returns null when no counter is open", () => {
    expect(estimateWait({ ahead: 3, servers: 0, avgServiceSec: 300 })).toBeNull();
  });

  it("formats friendly ranges", () => {
    expect(formatWait(120)).toBe("less than 5 min");
    expect(formatWait(1200, 900, 1560)).toBe("15–25 min");
    expect(formatWait(600, 600, 600)).toBe("about 10 min");
    expect(formatWait(70 * 60)).toBe("about 1 h 10 min");
  });

  it("moving average ignores outliers and falls back with little data", () => {
    expect(movingAverage([300, 5, 400, 20_000, 500], 999)).toBe(400);
    expect(movingAverage([300], 999)).toBe(999);
  });

  it("remaining time never drops to zero for an overrunning service", () => {
    const servedAt = new Date(Date.now() - 20 * 60_000);
    expect(remainingSec(600, servedAt)).toBe(60);
    expect(remainingSec(600, null)).toBe(600);
  });
});

describe("phones and privacy", () => {
  it("normalizes Indian and international numbers", () => {
    expect(normalizePhone("98765 43210")).toBe("+919876543210");
    expect(normalizePhone("919876543210")).toBe("+919876543210"); // WhatsApp format
    expect(normalizePhone("+44 7700 900123")).toBe("+447700900123");
    expect(normalizePhone("09876543210")).toBe("+919876543210");
    expect(normalizePhone("12")).toBeNull();
  });

  it("masks names and phones for shared screens", () => {
    expect(maskName("Rahul Kumar")).toBe("R*** K.");
    expect(maskName("priya")).toBe("P***");
    expect(maskPhone("+919876543210")).toBe("+91 ••••• 3210");
  });
});

describe("codes", () => {
  it("generates readable branch codes and unguessable slugs", () => {
    expect(generateBranchShortCode()).toMatch(/^BR-[2-9A-HJ-KMNP-Z]{4}$/);
    expect(generatePublicSlug().length).toBeGreaterThanOrEqual(21);
    expect(new Set(Array.from({ length: 200 }, () => generatePublicSlug())).size).toBe(200);
  });

  it("normalizes typed branch codes", () => {
    expect(normalizeShortCode("br 7kq2")).toBe("BR-7KQ2");
    expect(normalizeShortCode("BR-7KQ2")).toBe("BR-7KQ2");
    expect(normalizeShortCode("7kq2")).toBe("BR-7KQ2");
  });
});

describe("custom field answers", () => {
  const validate = buildAnswersValidator([
    { key: "name", label: "Name", type: "text", required: true },
    { key: "partySize", label: "Party", type: "number", required: true, min: 1, max: 20 },
    { key: "stylist", label: "Stylist", type: "select", required: false, options: ["Any", "Chair 1"] },
  ]);

  it("accepts valid answers, coerces numbers, strips unknown keys", () => {
    expect(validate.parse({ name: " Asha ", partySize: "4", extra: "x" })).toEqual({ name: "Asha", partySize: 4 });
  });

  it("rejects missing required, out-of-range and unknown options", () => {
    expect(validate.safeParse({ partySize: 2 }).success).toBe(false);
    expect(validate.safeParse({ name: "A", partySize: 50 }).success).toBe(false);
    expect(validate.safeParse({ name: "A", partySize: 2, stylist: "Nope" }).success).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { evaluateZoneLifecycle } from "./zone-lifecycle";
import type { StructuralZone } from "./support-resistance";
import type { PriceCandle } from "../indicators/moving-average";

const resistance: StructuralZone = {
  id: "resistance-1", side: "resistance", lower: 99, upper: 101, center: 100,
  tests: 3, independentRejections: 3, strength: "established",
  firstTestIndex: 1, lastTestIndex: 2, maxReaction: 2,
};

function bars(closes: number[], highs = closes, lows = closes): PriceCandle[] {
  return closes.map((close, i) => ({
    time: 1_700_000_000 + i * 60,
    open: close, high: Math.max(highs[i], close), low: Math.min(lows[i], close), close,
  }));
}

describe("evaluateZoneLifecycle", () => {
  it("requires consecutive closes beyond a zone before confirming a break", () => {
    const candles = bars([100, 102, 100.5, 102, 103]);
    const result = evaluateZoneLifecycle(resistance, candles, 4, 2, { breakConfirmBars: 2 });
    expect(result.status).toBe("broken");
    expect(result.statusIndex).toBe(4);
    expect(result.breakDirection).toBe("up");
  });

  it("recognises a resistance-to-support flip only after retest and confirmation", () => {
    const candles = bars(
      [100, 102, 103, 102, 101.2, 102],
      [100, 102, 103, 103, 102, 103],
      [100, 102, 102, 101, 100.5, 101],
    );
    const result = evaluateZoneLifecycle(resistance, candles, 5, 2, { breakConfirmBars: 2 });
    expect(result.status).toBe("flipped");
    expect(result.statusIndex).toBe(5);
  });

  it("does not inspect candles after currentIndex", () => {
    const candles = bars([100, 102, 102, 103, 90, 90]);
    const result = evaluateZoneLifecycle(resistance, candles, 3, 2, { breakConfirmBars: 2 });
    expect(result.status).toBe("broken");
    expect(result.statusIndex).toBe(3);
  });

  it("expires untouched active zones after the configured age", () => {
    const candles = bars([100, 100, 100, 100, 100, 100]);
    const result = evaluateZoneLifecycle(resistance, candles, 5, 2, { maxAgeBars: 2 });
    expect(result.status).toBe("expired");
    expect(result.statusIndex).toBe(5);
  });

  it("refreshes zone age after a later interaction", () => {
    const candles = bars([100, 100, 100, 100, 100, 100, 100], [100, 100, 100, 101, 101, 100, 100], [100, 100, 100, 100, 100, 100, 100]);
    const result = evaluateZoneLifecycle(resistance, candles, 6, 2, { maxAgeBars: 2 });
    expect(result.status).toBe("active");
    expect(result.lastInteractionIndex).toBe(6);
  });

  it("clears a failed break candidate before counting a new sequence", () => {
    const candles = bars([100, 102, 100, 102, 103]);
    const result = evaluateZoneLifecycle(resistance, candles, 4, 2, { breakConfirmBars: 2 });
    expect(result.status).toBe("broken");
    expect(result.statusIndex).toBe(4);
  });

  it("rejects invalid configuration and future zone availability", () => {
    const candles = bars([100, 100, 100]);
    expect(() => evaluateZoneLifecycle(resistance, candles, 2, 3)).toThrow(/availableFromIndex/);
    expect(() => evaluateZoneLifecycle(resistance, candles, 2, 2, { breakConfirmBars: 0 })).toThrow(/configuration/);
  });
});

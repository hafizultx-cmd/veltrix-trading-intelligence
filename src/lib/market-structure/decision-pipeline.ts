import type { AlignmentResult } from "./multi-timeframe";
import type { EntrySetupCandidate } from "./entry-setups";
import type { StructuralZone } from "./support-resistance";
import { buildTradePlan, type TradePlan } from "./trade-plan";

export type DecisionStatus = "approved-candidate" | "rejected";
export interface DecisionInput {
  candidate: EntrySetupCandidate;
  alignment: AlignmentResult;
  opposingZones: StructuralZone[];
  pipSize: number;
  zoneBuffer?: number;
  maxStopDistancePips?: number;
  minimumRiskRewardTp1?: number;
}
export interface DecisionResult {
  status: DecisionStatus;
  direction: EntrySetupCandidate["direction"];
  grade: AlignmentResult["grade"];
  setup: EntrySetupCandidate["setup"];
  plan: TradePlan | null;
  reasons: string[];
}

/**
 * Deterministic, non-executing gate that combines a closed-candle setup
 * candidate with H1/M15/M5 structure and instrument-aware risk planning.
 * "approved-candidate" means the configured technical gates passed; it is
 * not a promise of execution, profitability or a statistically validated edge.
 */
export function evaluateTradeCandidate(input: DecisionInput): DecisionResult {
  const { candidate, alignment } = input;
  const reject = (reason:string):DecisionResult => ({
    status:"rejected",direction:candidate.direction,grade:alignment.grade,
    setup:candidate.setup,plan:null,reasons:[reason],
  });
  if (!Number.isFinite(candidate.triggerPrice) || candidate.triggerPrice<=0 ||
      !Number.isFinite(candidate.invalidationPrice) || candidate.invalidationPrice<=0)
    return reject("Candidate entry or invalidation price is invalid.");
  if (alignment.grade==="no-trade" || alignment.grade==="insufficient-data" || !alignment.direction)
    return reject("Multi-timeframe analysis did not approve a directional bias.");
  if (alignment.direction!==candidate.direction)
    return reject("Entry setup direction conflicts with the multi-timeframe direction.");
  if (input.maxStopDistancePips!==undefined &&
      (!Number.isFinite(input.maxStopDistancePips)||input.maxStopDistancePips<=0))
    return reject("Maximum stop distance must be a positive finite number.");
  if (input.minimumRiskRewardTp1!==undefined &&
      (!Number.isFinite(input.minimumRiskRewardTp1)||input.minimumRiskRewardTp1<0))
    return reject("Minimum TP1 risk/reward must be a non-negative finite number.");

  let plan:TradePlan;
  try {
    plan=buildTradePlan({
      direction:candidate.direction,entry:candidate.triggerPrice,
      stopLoss:candidate.invalidationPrice,pipSize:input.pipSize,
      opposingZones:input.opposingZones,zoneBuffer:input.zoneBuffer,
    });
  } catch(error) {
    return reject(error instanceof Error ? error.message : "Trade plan validation failed.");
  }
  if(input.maxStopDistancePips!==undefined && plan.stopDistancePips>input.maxStopDistancePips)
    return reject("Stop distance exceeds the configured maximum.");
  if(input.minimumRiskRewardTp1!==undefined && plan.riskReward.tp1<input.minimumRiskRewardTp1)
    return reject("TP1 risk/reward is below the configured minimum.");

  return {
    status:"approved-candidate",direction:candidate.direction,grade:alignment.grade,
    setup:candidate.setup,plan,
    reasons:[
      "Entry setup was detected on a closed candle.",
      alignment.rationale,
      "Stop-loss is on the protective side of entry.",
      "Instrument pip size was supplied explicitly.",
      "Target ordering and risk/reward calculations passed validation.",
      "This is a technical candidate only; spread, session, news, execution and live-feed freshness checks remain separate.",
    ],
  };
}

import type { PriceCandle } from "../indicators/moving-average";
import type { StructuralZone } from "./support-resistance";
import type { ZoneLifecycleStatus } from "./zone-lifecycle";
import { measureZoneInteractions, type ZoneInteractionConfig, type ZoneInteractionEvidence } from "./zone-interactions";

export interface AuditedZoneContext {
  zone:StructuralZone;
  lifecycle:ZoneLifecycleStatus;
  availableFromIndex:number;
  evidence:ZoneInteractionEvidence;
}

/** Builds an entry context using post-availability retest evidence, not pivot count proxies. */
export function buildAuditedZoneContext(
 zone:StructuralZone,candles:PriceCandle[],lifecycle:ZoneLifecycleStatus,
 availableFromIndex:number,endIndex=candles.length-1,
 config:Partial<ZoneInteractionConfig>={}
):AuditedZoneContext {
 const evidence=measureZoneInteractions(zone,candles,availableFromIndex,endIndex,config);
 const rejections=evidence.independentRejections;
 return {zone:{...zone,tests:evidence.tests,independentRejections:rejections,
  lastTestIndex:evidence.lastTouchIndex??zone.lastTestIndex,
  maxReaction:evidence.maxReaction,strength:rejections>=3?"established":
   rejections===2?"strong":rejections===1?"observed":"candidate"},
  lifecycle,availableFromIndex,evidence};
}

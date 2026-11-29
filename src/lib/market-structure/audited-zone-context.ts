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
 return {zone:{...zone,tests:evidence.tests,independentRejections:evidence.independentRejections,
  maxReaction:evidence.maxReaction,strength:evidence.independentRejections>=3?"established":
   evidence.independentRejections===2?"strong":evidence.independentRejections===1?"observed":"candidate"},
  lifecycle,availableFromIndex,evidence};
}

export type SourceDates = {
  publishedAt?: string | null;
  updatedAt?: string | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  eventAt?: string | null;
  fetchedAt: string;
  lastVerifiedAt?: string | null;
};
export type FreshnessPolicy = { maxAgeDays: number; requireEffectiveNow?: boolean };
export type FreshnessResult = { status: "fresh" | "stale" | "expired" | "undated" | "invalid_date"; ageDays: number | null; revalidate: boolean };
const DAY=86_400_000;
function parse(value?:string|null):number|null {
  if (!value) return null;
  const n=Date.parse(value);
  return Number.isFinite(n)?n:null;
}
/** Publication, update, effective, event and retrieval dates are never conflated. */
export function assessSourceFreshness(dates:SourceDates,policy:FreshnessPolicy,now: string):FreshnessResult {
  const nowMs=parse(now), fetched=parse(dates.fetchedAt);
  if (nowMs===null || fetched===null) return {status:"invalid_date",ageDays:null,revalidate:true};
  const published=parse(dates.publishedAt), updated=parse(dates.updatedAt), effectiveFrom=parse(dates.effectiveFrom), effectiveTo=parse(dates.effectiveTo);
  if ((dates.publishedAt && published===null)||(dates.updatedAt && updated===null)||(dates.effectiveFrom && effectiveFrom===null)||(dates.effectiveTo && effectiveTo===null)) return {status:"invalid_date",ageDays:null,revalidate:true};
  if (policy.requireEffectiveNow && effectiveTo!==null && effectiveTo<nowMs) return {status:"expired",ageDays:null,revalidate:true};
  const basis=updated ?? published;
  if (basis===null) return {status:"undated",ageDays:null,revalidate:true};
  const ageDays=Math.max(0,Math.floor((nowMs-basis)/DAY));
  const stale=ageDays>policy.maxAgeDays || nowMs-fetched>policy.maxAgeDays*DAY;
  return {status:stale?"stale":"fresh",ageDays,revalidate:stale || !dates.lastVerifiedAt || parse(dates.lastVerifiedAt)===null || nowMs-(parse(dates.lastVerifiedAt) as number)>policy.maxAgeDays*DAY};
}

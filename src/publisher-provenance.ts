export type IndependenceStatus = "independent" | "dependent" | "unknown";
export type PublisherRecord = {
  url: string;
  publisherId?: string | null;
  parentPublisherId?: string | null;
  syndicationId?: string | null;
  contentFingerprint?: string | null;
  sourceClass?: "primary_authority" | "primary_data" | "reporting" | "commentary" | "user_generated" | "unknown";
};
function registrableDomain(raw: string): string {
  try {
    const labels = new URL(raw).hostname.toLowerCase().replace(/^www\./u,"").split(".").filter(Boolean);
    if (labels.length < 2) return labels.join(".");
    const suffix = labels.slice(-2).join(".");
    const compound = new Set(["com.tr","gov.tr","org.tr","net.tr","edu.tr","co.uk","com.au","co.nz","com.br","co.jp","co.in","com.mx"]);
    return labels.slice(-(compound.has(suffix) ? 3 : 2)).join(".");
  } catch { return ""; }
}
export function assessPublisherIndependence(a: PublisherRecord, b: PublisherRecord): IndependenceStatus {
  if (a.publisherId && b.publisherId && a.publisherId === b.publisherId) return "dependent";
  if (a.parentPublisherId && b.parentPublisherId && a.parentPublisherId === b.parentPublisherId) return "dependent";
  if (a.syndicationId && b.syndicationId && a.syndicationId === b.syndicationId) return "dependent";
  if (a.contentFingerprint && b.contentFingerprint && a.contentFingerprint === b.contentFingerprint) return "dependent";
  const da = registrableDomain(a.url), db = registrableDomain(b.url);
  if (da && db && da === db) return "dependent";
  if (a.publisherId && b.publisherId && a.publisherId !== b.publisherId &&
      a.parentPublisherId && b.parentPublisherId && a.parentPublisherId !== b.parentPublisherId &&
      (!a.syndicationId || !b.syndicationId || a.syndicationId !== b.syndicationId) &&
      (!a.contentFingerprint || !b.contentFingerprint || a.contentFingerprint !== b.contentFingerprint)) return "independent";
  return "unknown";
}
export function sourceCompetence(sourceClass: PublisherRecord["sourceClass"], claimDomain: "law" | "statistics" | "news" | "general"): "high" | "medium" | "low" | "unknown" {
  if (sourceClass === "primary_authority" && claimDomain === "law") return "high";
  if (sourceClass === "primary_data" && claimDomain === "statistics") return "high";
  if (sourceClass === "reporting" && claimDomain === "news") return "medium";
  if (sourceClass === "commentary" || sourceClass === "user_generated") return "low";
  if (sourceClass === "primary_authority" || sourceClass === "primary_data") return "medium";
  return "unknown";
}

export type ResearchQualitySource = {
  url: string;
  title?: string;
  snippet?: string;
  extracted_content?: string | null;
  extraction_status: string;
  evidence_stage?: string;
  published_date?: string | null;
};

export type ResearchQualityRequirement = {
  id: string;
  label: string;
  critical: boolean;
  reason: string;
  matches: (source: ResearchQualitySource) => boolean;
  /** Minimum number of distinct publisher domains required by this check. */
  minimumDistinctPublishers?: number;
};

const normalize = (value: string) => value.toLocaleLowerCase("tr-TR")
  .normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ı/g, "i");

function hostOf(source: ResearchQualitySource): string {
  try { return new URL(source.url).hostname.toLowerCase(); } catch { return ""; }
}

/** Only extracted page text can establish topical evidence; titles/snippets are discovery metadata. */
function extractedTextOf(source: ResearchQualitySource): string {
  return normalize(source.extracted_content || "");
}

function officialExtracted(source: ResearchQualitySource, domains: string[]): boolean {
  const host = hostOf(source);
  return source.extraction_status === "extracted" &&
    Boolean(source.extracted_content?.trim()) &&
    (host.endsWith(".gov.tr") || host === "resmigazete.gov.tr" || host.endsWith(".resmigazete.gov.tr") ||
      host === "epias.com.tr" || host.endsWith(".epias.com.tr")) &&
    domains.some((domain) => host === domain || host.endsWith("." + domain));
}

/**
 * Build a single acceptance plan for a research brief. This plan is shared by
 * runtime quality reporting and deterministic tests; search snippets never
 * satisfy a verified-evidence requirement.
 */
export function buildResearchQualityPlan(query: string): ResearchQualityRequirement[] {
  const q = normalize(query);
  const hasGes = /\bges\b|gunes enerjisi|fotovoltaik|solar/u.test(q);
  const asksSupport = /destek|tesvik|hibe|finansman|kredi|yatirim|basvuru|sart|kosul/u.test(q);
  const asksIpard = /ipard|tkdk|302[- ]?7/u.test(q);
  if ((!hasGes || !asksSupport) && !asksIpard) {
    const stopWords = new Set(["icin", "için", "olan", "olarak", "nedir", "hakkinda", "hakkında", "with", "from", "that", "this", "what", "when", "where", "which", "about", "the", "and", "for"]);
    const topicTerms = q.split(/[^\\p{L}\\p{N}]+/u).filter((term) => term.length >= 4 && !stopWords.has(term));
    return [{
      id: "general_full_text_source_coverage",
      label: "Genel konu için farklı yayıncılardan okunmuş tam metin kaynaklar",
      critical: true,
      reason: "Genel araştırmanın asgari kaynak kapsamı için, konuya ilişkin tam metni okunmuş en az iki farklı yayıncı alan adı gerekir. Bu koşul tek başına bağımsız doğrulama veya iddia-kaynak uyumu kanıtı değildir.",
      minimumDistinctPublishers: 2,
      matches: (source) => {
        const content = extractedTextOf(source);
        return source.extraction_status === "extracted" && content.length >= 250 &&
          (topicTerms.length === 0 || topicTerms.some((term) => content.includes(term)));
      },
    }];
  }

  const requirements: ResearchQualityRequirement[] = hasGes && asksSupport ? [
    {
      id: "ges_investment_incentives",
      label: "Yatırım teşvikleri ve vergi destekleri",
      critical: true,
      reason: "Yatırım teşvik belgesi, KDV/gümrük/vergi unsurları ve güncel uygunluk doğrudan yetkili kaynaktan okunmalı.",
      matches: (s) => officialExtracted(s, ["yatirimadestek.gov.tr", "sanayi.gov.tr"]) &&
        /yatirim|tesvik|vergi|kdv|gumruk|ges|gunes enerjisi/u.test(extractedTextOf(s)),
    },
    {
      id: "ges_unlicensed_generation",
      label: "Lisanssız üretim ve öz tüketim",
      critical: true,
      reason: "Çatı/öz tüketim şartları ve başvuru belgeleri güncel mevzuat veya EPDK kaynağından okunmalı.",
      matches: (s) => officialExtracted(s, ["epdk.gov.tr", "mevzuat.gov.tr"]) &&
        /lisanssiz|oz tuketim|mahsuplasma|elektrik piyasasinda lisanssiz|ges|gunes enerjisi/u.test(extractedTextOf(s)),
    },
    {
      id: "yeka_annual_notice",
      label: "YEKA yıllık duyuru ve yarışma şartları",
      critical: true,
      reason: "Yıllık duyuru/şartname, sonuç belgesiyle karıştırılmamalı.",
      matches: (s) => officialExtracted(s, ["enerji.gov.tr", "resmigazete.gov.tr"]) &&
        ["yeka_competition_schedule", "yeka_competition_notice_or_documents"].includes(s.evidence_stage || "") &&
        /yeka/u.test(extractedTextOf(s)),
    },
    {
      id: "yeka_final_results",
      label: "YEKA kesin yarışma sonuçları",
      critical: true,
      reason: "İlk ilan edilen kapasite değil, iptaller sonrası kesin tahsis sonucu esas alınmalı.",
      matches: (s) => officialExtracted(s, ["enerji.gov.tr"]) &&
        s.evidence_stage === "yeka_competition_results" && /yeka/u.test(extractedTextOf(s)),
    },
    {
      id: "yekdem_current_basis",
      label: "YEKDEM liste, tarife ve birim dayanağı",
      critical: true,
      reason: "Başvuru duyurusu, nihai liste ve aylık üretici fiyatı ayrı kayıtlar ve doğru birimlerle gösterilmeli.",
      matches: (s) => officialExtracted(s, ["epdk.gov.tr", "resmigazete.gov.tr", "epias.com.tr"]) &&
        /yekdem|nihai yek listesi|tl kr\/kwh|kurus\/kwh/u.test(extractedTextOf(s)),
    },
  ] : [];

  if (asksIpard) {
    requirements.push(
      {
        id: "ipard_current_call_notice",
        label: "IPARD çağrı ilanı ve takvimi",
        critical: true,
        reason: "Çağrı numarası ve başvuru takvimi aynı güncel resmî çağrı ilanından doğrulanmalı.",
        matches: (s) => officialExtracted(s, ["tkdk.gov.tr", "ipard.tarimorman.gov.tr", "yatirimadestek.gov.tr"]) &&
          /ipard/u.test(extractedTextOf(s)) && /13\.?\s*(basvuru )?cagri|on ucuncu/u.test(extractedTextOf(s)),
      },
      {
        id: "ipard_current_measure_guide",
        label: "IPARD 302-7 güncel uygulama rehberi",
        critical: true,
        reason: "Eski çağrı rehberi güncel çağrı koşulu, destek oranı veya uygun harcama kanıtı sayılamaz.",
        matches: (s) => officialExtracted(s, ["tkdk.gov.tr", "ipard.tarimorman.gov.tr"]) &&
          /302[- ]?7/u.test(extractedTextOf(s)) &&
          /13\.?\s*(basvuru )?cagri|on ucuncu/u.test(extractedTextOf(s)) &&
          /basvuru rehberi|uygulama rehberi|teknik proje hazirlama/u.test(extractedTextOf(s)),
      },
    );
  }

  return requirements;
}

export type ResearchQualityResult = {
  required: number;
  verified: number;
  incomplete: Array<{ id: string; label: string; reason: string }>;
  checks: Array<{ id: string; label: string; critical: boolean; status: "verified" | "not_verified" }>;
  complete: boolean;
};

/** Only opened, extracted, official source text can satisfy a critical check. */
export function evaluateResearchQuality(
  requirements: ResearchQualityRequirement[],
  sources: ResearchQualitySource[],
): ResearchQualityResult {
  const publisherKey = (source: ResearchQualitySource): string => {
    const host = hostOf(source).replace(/^www\\./u, "");
    const labels = host.split(".").filter(Boolean);
    if (labels.length < 2) return host;
    const multiLabelSuffixes = new Set(["com.tr", "gov.tr", "org.tr", "net.tr", "edu.tr", "co.uk", "com.au", "co.nz", "com.br", "co.jp", "co.in", "com.mx"]);
    const suffix = labels.slice(-2).join(".");
    return labels.slice(-(multiLabelSuffixes.has(suffix) ? 3 : 2)).join(".");
  };
  const requirementSatisfied = (item: ResearchQualityRequirement): boolean => {
    const matched = sources.filter(item.matches);
    if (item.minimumDistinctPublishers) {
      return new Set(matched.map(publisherKey).filter(Boolean)).size >= item.minimumDistinctPublishers;
    }
    return matched.length > 0;
  };
  const checks = requirements.map((item) => ({
    id: item.id,
    label: item.label,
    critical: item.critical,
    status: requirementSatisfied(item) ? "verified" as const : "not_verified" as const,
  }));
  const incomplete = requirements
    .filter((item) => item.critical && !requirementSatisfied(item))
    .map(({ id, label, reason }) => ({ id, label, reason }));
  const verified = checks.filter((item) => item.status === "verified").length;
  return {
    required: checks.length,
    verified,
    incomplete,
    checks,
    complete: incomplete.length === 0,
  };
}

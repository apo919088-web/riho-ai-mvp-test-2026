import type { ClaimConflict } from "./contradiction-detection";
export type SemanticEvidenceVerdict = "supported" | "contradicted" | "insufficient" | "ambiguous";
export type SemanticTaskSource = { url: string; extraction_status: string; extracted_content?: string | null };
export type SemanticEvidenceTask = { claimId: string; claimText: string; passageId: string; passageText: string; sourceUrl: string };
export type SemanticNormalizedClaim = {
  entity: string; predicate: string; period: string; geography: string; unit: string;
  value: string | number | null; polarity: "positive" | "negative" | "neutral";
};
export interface SemanticEvidenceAssessment {
  claimId: string; passageId: string; verdict: SemanticEvidenceVerdict;
  evidenceQuote: string; rationale: string; confidence: number;
  normalizedClaim?: SemanticNormalizedClaim;
}
const verdicts = new Set<SemanticEvidenceVerdict>(["supported","contradicted","insufficient","ambiguous"]);
const normalize = (value: string) => value.toLocaleLowerCase("tr-TR").normalize("NFD")
  .replace(/\p{Diacritic}/gu,"").replace(/ı/g,"i").replace(/\s+/gu," ").trim();

function passageForLocator(content: string, suffix: string): { id: string; text: string } | null {
  const page = suffix.match(/pdf\s*s\.?\s*(\d+)/iu)?.[1];
  if (page) {
    const marker = "[PDF SAYFA " + page + "]";
    const start = content.indexOf(marker);
    if (start < 0) return null;
    const next = content.indexOf("[PDF SAYFA ", start + marker.length);
    return { id: "pdf-page-" + page, text: content.slice(start, next < 0 ? undefined : next).trim() };
  }
  const heading = suffix.match(/\(\s*(?:bölüm|başlık)\s*:\s*([^.;|)]+)\s*\)|\(\s*([^()]+?)\s*\)/iu)?.slice(1).find(Boolean)?.trim();
  if (!heading) return null;
  const lines = content.replace(/\\r\\n|\\n|\\r/gu,"\n").replace(/\r\n?/gu,"\n").split("\n");
  const target = normalize(heading);
  const start = lines.findIndex(line => normalize(line.replace(/^\s*#{1,6}\s*/u,"")).includes(target));
  if (start < 0) return null;
  const headingMatch = lines[start].match(/^\s*(#{1,6})\s/u);
  let end = Math.min(lines.length, start + 21);
  if (headingMatch) {
    const level = headingMatch[1].length;
    for (let i=start+1;i<lines.length;i++) {
      const next = lines[i].match(/^\s*(#{1,6})\s/u);
      if (next && next[1].length <= level) { end=i; break; }
    }
  } else {
    end=Math.min(lines.length,start+21);
  }
  return { id: "heading-" + start, text: lines.slice(start,end).join("\n").slice(0,6000).trim() };
}

/** Build tasks only from exact, extracted source passages linked on report lines. */
export function buildSemanticEvidenceTasks(answer: string, sources: SemanticTaskSource[], maxTasks=20): SemanticEvidenceTask[] {
  const register = answer.toLocaleLowerCase("tr-TR").lastIndexOf("kaynak kaydı");
  const findings = register >= 0 ? answer.slice(0,register) : answer;
  const tasks: SemanticEvidenceTask[] = [];
  const lines = findings.split(/\r?\n/u);
  for (let lineIndex=0;lineIndex<lines.length;lineIndex++) {
    const line=lines[lineIndex];
    const matches=[...line.matchAll(/\[(\d+)\]\((https?:\/\/[^)\s]+)\)/gu)];
    if (!matches.length) continue;
    const first=matches[0].index ?? 0;
    const claimText=line.slice(0,first).replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/u,"").trim();
    if (claimText.length<12) continue;
    for(let i=0;i<matches.length;i++) {
      const match=matches[i];
      const source=sources.find(item=>{
        try { return new URL(item.url).toString()===new URL(match[2].replace(/&amp;/gu,"&")).toString(); } catch { return false; }
      });
      if(!source || source.extraction_status!=="extracted" || !source.extracted_content) continue;
      const suffixStart=(match.index ?? 0)+match[0].length;
      const next=matches[i+1];
      const suffix=line.slice(suffixStart,next?.index);
      const passage=passageForLocator(source.extracted_content,suffix);
      if(!passage || passage.text.length<30) continue;
      tasks.push({claimId:"line-"+lineIndex+"-citation-"+i,claimText,passageId:passage.id,passageText:passage.text.slice(0,6000),sourceUrl:source.url});
      if(tasks.length>=maxTasks) return tasks;
    }
  }
  return tasks;
}

/** Parse model output as untrusted data; every assessment must quote the exact cited passage. */
export function parseSemanticEvidenceBatch(raw: string, tasks: SemanticEvidenceTask[]): SemanticEvidenceAssessment[] | null {
  let cleaned=raw.trim();
  const fence=String.fromCharCode(96,96,96);
  if(cleaned.startsWith(fence)) {
    const firstLine=cleaned.indexOf("\n");
    if(firstLine>=0) cleaned=cleaned.slice(firstLine+1);
  }
  if(cleaned.endsWith(fence)) cleaned=cleaned.slice(0,-3).trim();
  let value:unknown;
  try { value=JSON.parse(cleaned); } catch { return null; }
  if(!value || typeof value!=="object" || Array.isArray(value)) return null;
  const items=(value as Record<string,unknown>).assessments;
  if(!Array.isArray(items) || items.length!==tasks.length) return null;
  const byId=new Map(tasks.map(task=>[task.claimId,task]));
  const seen=new Set<string>();
  const parsed:SemanticEvidenceAssessment[]=[];
  for(const rawItem of items) {
    if(!rawItem || typeof rawItem!=="object" || Array.isArray(rawItem)) return null;
    const item=rawItem as Record<string,unknown>;
    if(typeof item.claimId!=="string" || seen.has(item.claimId)) return null;
    const task=byId.get(item.claimId);
    if(!task || item.passageId!==task.passageId || typeof item.verdict!=="string" || !verdicts.has(item.verdict as SemanticEvidenceVerdict) ||
      typeof item.evidenceQuote!=="string" || item.evidenceQuote.trim().length<8 ||
      typeof item.rationale!=="string" || item.rationale.trim().length<8 || item.rationale.length>1200) return null;
    let rawConfidence:number;
    if(typeof item.confidence==="number") rawConfidence=item.confidence;
    else if(typeof item.confidence==="string" && Number.isFinite(Number(item.confidence))) rawConfidence=Number(item.confidence);
    else return null;
    let confidence=rawConfidence;
    if(rawConfidence>1 && rawConfidence<=100) confidence=rawConfidence/100;
    if(!Number.isFinite(confidence) || confidence<0 || confidence>1) return null;
    const normalizedPassage=task.passageText.replace(/\s+/gu," ");
    const normalizedQuote=item.evidenceQuote.replace(/\s+/gu," ").trim();
    if(!task.passageText.includes(item.evidenceQuote) && !normalizedPassage.includes(normalizedQuote)) return null;
    if(item.normalizedClaim===undefined || !item.normalizedClaim || typeof item.normalizedClaim!=="object" || Array.isArray(item.normalizedClaim)) return null;
    const n=item.normalizedClaim as Record<string,unknown>;
    if(typeof n.entity!=="string" || !n.entity.trim() || typeof n.predicate!=="string" || !n.predicate.trim()) return null;
    if(n.value!==undefined && n.value!==null && typeof n.value!=="string" && typeof n.value!=="number") return null;
    const polarity=n.polarity==="positive" || n.polarity==="negative" || n.polarity==="neutral" ? n.polarity : "neutral";
    const normalizedClaim:SemanticNormalizedClaim={
      entity:n.entity.trim(),predicate:n.predicate.trim(),
      period:typeof n.period==="string" && n.period.trim() ? n.period.trim() : "unspecified",
      geography:typeof n.geography==="string" && n.geography.trim() ? n.geography.trim() : "unspecified",
      unit:typeof n.unit==="string" && n.unit.trim() ? n.unit.trim() : "none",
      value:n.value===undefined ? null : n.value as string|number|null,
      polarity,
    };
    seen.add(item.claimId);
    parsed.push({claimId:item.claimId,passageId:task.passageId,verdict:item.verdict as SemanticEvidenceVerdict,evidenceQuote:item.evidenceQuote,rationale:item.rationale.trim(),confidence,normalizedClaim});
  }
  return parsed;
}

/** A supported verdict with a verbatim quote and confidence threshold is still an assessment, not mathematical proof. */
export function semanticEvidencePasses(assessments: SemanticEvidenceAssessment[] | null, minimumConfidence=0.85): boolean {
  return Boolean(assessments?.length && assessments.every(item=>item.verdict==="supported" && item.confidence>=minimumConfidence));
}

/** Detect when two cited publishers support and contradict the same report claim. */
export function detectSemanticSourceDisagreements(tasks: SemanticEvidenceTask[], assessments: SemanticEvidenceAssessment[]): ClaimConflict[] {
  const taskById=new Map(tasks.map(task=>[task.claimId,task]));
  const conflicts:ClaimConflict[]=[];
  for(let i=0;i<assessments.length;i++) for(let j=i+1;j<assessments.length;j++) {
    const left=assessments[i], right=assessments[j];
    const leftTask=taskById.get(left.claimId), rightTask=taskById.get(right.claimId);
    if(!leftTask || !rightTask || normalize(leftTask.claimText)!==normalize(rightTask.claimText)) continue;
    const disagreement=(left.verdict==="supported" && right.verdict==="contradicted") ||
      (left.verdict==="contradicted" && right.verdict==="supported");
    if(disagreement) conflicts.push({
      leftClaimId:left.claimId,rightClaimId:right.claimId,kind:"source_disagreement",
      passageIds:[left.passageId,right.passageId],
    });
  }
  return conflicts;
}

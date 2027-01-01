import { describe, expect, it } from "vitest";
import {
  buildSemanticEvidenceTasks, detectSemanticSourceDisagreements,
  parseSemanticEvidenceBatch, semanticEvidencePasses,
} from "./semantic-evidence";
const source={url:"https://example.gov.tr/report",extraction_status:"extracted",extracted_content:"# Destek koşulları\n\nYatırım teşvik belgesi kapsamında güneş enerjisi yatırımları değerlendirilir.\n\n# Tarihler\n\nBaşvurular 2027 yılında alınır."};
const answer="Güneş enerjisi yatırımları teşvik belgesi kapsamında değerlendirilir. [1](https://example.gov.tr/report) (Başlık: Destek koşulları)\n\nKaynak Kaydı";
const normalizedClaim={entity:"güneş enerjisi yatırımı",predicate:"eligibility",period:"2027",geography:"Türkiye",unit:"none",value:null,polarity:"positive" as const};
describe("semantic claim-to-evidence review",()=>{
 it("builds a task from the exact cited heading passage",()=>{
  const tasks=buildSemanticEvidenceTasks(answer,[source]);
  expect(tasks).toHaveLength(1);
  expect(tasks[0]).toMatchObject({claimText:"Güneş enerjisi yatırımları teşvik belgesi kapsamında değerlendirilir.",passageId:"heading-0"});
  expect(tasks[0].passageText).toContain("güneş enerjisi yatırımları değerlendirilir");
 });
 it("accepts a supported assessment only with a verbatim quote from the exact passage",()=>{
  const tasks=buildSemanticEvidenceTasks(answer,[source]);
  const raw=JSON.stringify({assessments:[{claimId:tasks[0].claimId,passageId:tasks[0].passageId,verdict:"supported",evidenceQuote:"güneş enerjisi yatırımları değerlendirilir",rationale:"The passage directly describes the stated eligibility context.",confidence:0.93,normalizedClaim}]});
  const parsed=parseSemanticEvidenceBatch(raw,tasks);
  expect(semanticEvidencePasses(parsed)).toBe(true);
 });
 it("accepts fenced JSON and whitespace-normalized quotes while normalizing percentage confidence",()=>{
  const tasks=buildSemanticEvidenceTasks(answer,[source]);
  const raw="\u0060\u0060\u0060json\n"+JSON.stringify({assessments:[{
   claimId:tasks[0].claimId,passageId:tasks[0].passageId,verdict:"supported",
   evidenceQuote:"güneş enerjisi\n yatırımları değerlendirilir",
   rationale:"The source directly states the eligibility context.",confidence:"92",
   normalizedClaim,
  }]})+"\n\u0060\u0060\u0060";
  const parsed=parseSemanticEvidenceBatch(raw,tasks);
  expect(parsed?.[0].confidence).toBe(0.92);
  expect(semanticEvidencePasses(parsed)).toBe(true);
 });
 it("fails closed for fabricated quotes, wrong passage IDs, missing normalized claims and malformed JSON",()=>{
  const tasks=buildSemanticEvidenceTasks(answer,[source]);
  const base={claimId:tasks[0].claimId,passageId:tasks[0].passageId,verdict:"supported",evidenceQuote:"güneş enerjisi yatırımları değerlendirilir",rationale:"The passage directly describes the stated eligibility context.",confidence:0.93,normalizedClaim};
  expect(parseSemanticEvidenceBatch("{",tasks)).toBeNull();
  expect(parseSemanticEvidenceBatch(JSON.stringify({assessments:[]}),tasks)).toBeNull();
  expect(parseSemanticEvidenceBatch(JSON.stringify({assessments:[{...base,evidenceQuote:"Bu ifade kaynakta yoktur."}]}),tasks)).toBeNull();
  expect(parseSemanticEvidenceBatch(JSON.stringify({assessments:[{...base,passageId:"invented"}]}),tasks)).toBeNull();
  const {normalizedClaim:ignored,...withoutNormalized}=base;
  expect(parseSemanticEvidenceBatch(JSON.stringify({assessments:[withoutNormalized]}),tasks)).toBeNull();
 });
 it("accepts neutral polarity for descriptive factual claims",()=>{
  const tasks=buildSemanticEvidenceTasks(answer,[source]);
  const neutral={...normalizedClaim,polarity:"neutral" as const};
  const raw=JSON.stringify({assessments:[{claimId:tasks[0].claimId,passageId:tasks[0].passageId,verdict:"supported",evidenceQuote:"güneş enerjisi yatırımları değerlendirilir",rationale:"The passage directly describes the claim.",confidence:0.93,normalizedClaim:neutral}]});
  expect(parseSemanticEvidenceBatch(raw,tasks)).not.toBeNull();
 });
 it("does not treat ambiguous, insufficient, contradicted or low-confidence judgments as support",()=>{
  const tasks=buildSemanticEvidenceTasks(answer,[source]);
  for(const verdict of ["ambiguous","insufficient","contradicted"]) {
   const parsed=parseSemanticEvidenceBatch(JSON.stringify({assessments:[{claimId:tasks[0].claimId,passageId:tasks[0].passageId,verdict,evidenceQuote:"güneş enerjisi yatırımları değerlendirilir",rationale:"The passage does not fully establish this claim.",confidence:0.99,normalizedClaim}]}),tasks);
   expect(semanticEvidencePasses(parsed)).toBe(false);
  }
  const low=parseSemanticEvidenceBatch(JSON.stringify({assessments:[{claimId:tasks[0].claimId,passageId:tasks[0].passageId,verdict:"supported",evidenceQuote:"güneş enerjisi yatırımları değerlendirilir",rationale:"The passage appears to support this.",confidence:0.5,normalizedClaim}]}),tasks);
  expect(semanticEvidencePasses(low)).toBe(false);
 });
 it("detects when one cited source supports a claim and another directly contradicts it",()=>{
  const tasks=[
   {claimId:"claim-a",claimText:"Destek oranı yüzde ellidir.",passageId:"pdf-page-5",passageText:"Destek oranı %50'dir.",sourceUrl:"https://a.example/report.pdf"},
   {claimId:"claim-b",claimText:"Destek oranı yüzde ellidir.",passageId:"heading-3",passageText:"Destek oranı %40'tır.",sourceUrl:"https://b.example/report"},
  ];
  const assessments=[
   {claimId:"claim-a",passageId:"pdf-page-5",verdict:"supported" as const,evidenceQuote:"Destek oranı %50'dir.",rationale:"The exact rate is stated.",confidence:0.95,normalizedClaim},
   {claimId:"claim-b",passageId:"heading-3",verdict:"contradicted" as const,evidenceQuote:"Destek oranı %40'tır.",rationale:"The source gives a different rate.",confidence:0.95,normalizedClaim},
  ];
  expect(detectSemanticSourceDisagreements(tasks,assessments)).toEqual([{
   leftClaimId:"claim-a",rightClaimId:"claim-b",kind:"source_disagreement",passageIds:["pdf-page-5","heading-3"],
  }]);
 });
});

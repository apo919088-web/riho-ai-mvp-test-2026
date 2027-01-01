import { describe, expect, it } from "vitest";
import { buildSemanticEvidenceTasks, parseSemanticEvidenceBatch, semanticEvidencePasses } from "./semantic-evidence";
const source={url:"https://example.gov.tr/report",extraction_status:"extracted",extracted_content:"# Destek koşulları\n\nYatırım teşvik belgesi kapsamında güneş enerjisi yatırımları değerlendirilir.\n\n# Tarihler\n\nBaşvurular 2027 yılında alınır."};
const answer="Güneş enerjisi yatırımları teşvik belgesi kapsamında değerlendirilir. [1](https://example.gov.tr/report) (Başlık: Destek koşulları)\n\nKaynak Kaydı";
describe("semantic claim-to-evidence review",()=>{
 it("builds a task from the exact cited heading passage",()=>{
  const tasks=buildSemanticEvidenceTasks(answer,[source]);
  expect(tasks).toHaveLength(1);
  expect(tasks[0]).toMatchObject({claimText:"Güneş enerjisi yatırımları teşvik belgesi kapsamında değerlendirilir.",passageId:"heading-0"});
  expect(tasks[0].passageText).toContain("güneş enerjisi yatırımları değerlendirilir");
 });
 it("accepts a supported assessment only with a verbatim quote from the exact passage",()=>{
  const tasks=buildSemanticEvidenceTasks(answer,[source]);
  const raw=JSON.stringify({assessments:[{claimId:tasks[0].claimId,passageId:tasks[0].passageId,verdict:"supported",evidenceQuote:"güneş enerjisi yatırımları değerlendirilir",rationale:"The passage directly describes the stated eligibility context.",confidence:0.93}]});
  const parsed=parseSemanticEvidenceBatch(raw,tasks);
  expect(semanticEvidencePasses(parsed)).toBe(true);
 });
 it("fails closed for fabricated quotes, wrong passage IDs, missing assessments and malformed JSON",()=>{
  const tasks=buildSemanticEvidenceTasks(answer,[source]);
  const base={claimId:tasks[0].claimId,passageId:tasks[0].passageId,verdict:"supported",evidenceQuote:"güneş enerjisi yatırımları değerlendirilir",rationale:"The passage directly describes the stated eligibility context.",confidence:0.93};
  expect(parseSemanticEvidenceBatch("{",tasks)).toBeNull();
  expect(parseSemanticEvidenceBatch(JSON.stringify({assessments:[]}),tasks)).toBeNull();
  expect(parseSemanticEvidenceBatch(JSON.stringify({assessments:[{...base,evidenceQuote:"Bu ifade kaynakta yoktur."}]}),tasks)).toBeNull();
  expect(parseSemanticEvidenceBatch(JSON.stringify({assessments:[{...base,passageId:"invented"}]}),tasks)).toBeNull();
 });
 it("does not treat ambiguous, insufficient, contradicted or low-confidence judgments as support",()=>{
  const tasks=buildSemanticEvidenceTasks(answer,[source]);
  for(const verdict of ["ambiguous","insufficient","contradicted"]) {
   const parsed=parseSemanticEvidenceBatch(JSON.stringify({assessments:[{claimId:tasks[0].claimId,passageId:tasks[0].passageId,verdict,evidenceQuote:"güneş enerjisi yatırımları değerlendirilir",rationale:"The passage does not fully establish this claim.",confidence:0.99}]}),tasks);
   expect(semanticEvidencePasses(parsed)).toBe(false);
  }
  const low=parseSemanticEvidenceBatch(JSON.stringify({assessments:[{claimId:tasks[0].claimId,passageId:tasks[0].passageId,verdict:"supported",evidenceQuote:"güneş enerjisi yatırımları değerlendirilir",rationale:"The passage appears to support this.",confidence:0.5}]}),tasks);
  expect(semanticEvidencePasses(low)).toBe(false);
 });
});

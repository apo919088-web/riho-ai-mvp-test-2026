import { describe, expect, it } from "vitest";
import { validateManagedOcrPage } from "./pdf-ocr-trust";
const page={pageNumber:2,text:"Yatırım teşvik belgesi",confidence:0.94,engine:"ocr-engine",engineVersion:"1.0",language:"tur+eng",renderedWidth:1600,renderedHeight:2200};
describe("managed OCR trust boundary",()=>{
 it("records server OCR provenance and page confidence",()=>{
  expect(validateManagedOcrPage(page,[1,2])?.evidenceStatus).toBe("ocr_high_confidence");
 });
 it("keeps low confidence OCR explicitly unverified",()=>{
  expect(validateManagedOcrPage({...page,confidence:0.4},[2])?.evidenceStatus).toBe("ocr_low_confidence");
 });
 it("rejects pages outside the server-authorized page set and forged dimensions",()=>{
  expect(validateManagedOcrPage(page,[1])).toBeNull();
  expect(validateManagedOcrPage({...page,renderedWidth:5000,renderedHeight:5000},[2])).toBeNull();
  expect(validateManagedOcrPage({...page,confidence:1.5},[2])).toBeNull();
 });
});

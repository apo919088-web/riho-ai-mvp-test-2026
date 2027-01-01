export type OcrPageResult = {
  pageNumber: number;
  text: string;
  confidence: number;
  engine: string;
  engineVersion: string;
  language: string;
  renderedWidth: number;
  renderedHeight: number;
};
export type ValidatedOcrPage = OcrPageResult & { provenance: "managed_server_ocr"; evidenceStatus: "ocr_high_confidence" | "ocr_low_confidence" };
export function validateManagedOcrPage(value: unknown, allowedPageNumbers: number[], maxChars=4000, minConfidence=0.85): ValidatedOcrPage | null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const p=value as Record<string,unknown>;
  if (!Number.isInteger(p.pageNumber) || !allowedPageNumbers.includes(p.pageNumber as number) ||
      typeof p.text!=="string" || !p.text.trim() || p.text.length>maxChars ||
      typeof p.confidence!=="number" || !Number.isFinite(p.confidence) || p.confidence<0 || p.confidence>1 ||
      typeof p.engine!=="string" || !p.engine.trim() || p.engine.length>80 ||
      typeof p.engineVersion!=="string" || !p.engineVersion.trim() || p.engineVersion.length>40 ||
      typeof p.language!=="string" || !p.language.trim() || p.language.length>32 ||
      !Number.isInteger(p.renderedWidth) || (p.renderedWidth as number)<1 || (p.renderedWidth as number)>5000 ||
      !Number.isInteger(p.renderedHeight) || (p.renderedHeight as number)<1 || (p.renderedHeight as number)>5000 ||
      (p.renderedWidth as number)*(p.renderedHeight as number)>12_000_000) return null;
  return {...p as OcrPageResult, provenance:"managed_server_ocr", evidenceStatus:p.confidence>=minConfidence?"ocr_high_confidence":"ocr_low_confidence"};
}

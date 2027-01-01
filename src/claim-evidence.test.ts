import { describe, expect, it } from "vitest";
import { hasLexicalEvidenceAnchor } from "./claim-evidence";

describe("claim-to-excerpt lexical evidence gate", () => {
  it("accepts a claim sharing a substantive term with the cited passage", () => {
    expect(hasLexicalEvidenceAnchor(
      "Güneş enerjisi yatırımları için teşvik belgesi uygulanır",
      "Yatırım teşvik belgesi kapsamında güneş enerjisi yatırımları değerlendirilir."
    )).toBe(true);
  });

  it("tolerates common Turkish suffixes without treating them as semantic proof", () => {
    expect(hasLexicalEvidenceAnchor(
      "Yatırımlar destek kapsamındadır",
      "Yatırımcıların destekleri ve başvuru şartları"
    )).toBe(true);
  });

  it("rejects a citation excerpt with no meaningful shared topic term", () => {
    expect(hasLexicalEvidenceAnchor(
      "YEKDEM üretici tarifesi 2027 yılında güncellendi",
      "Kurumun iletişim bilgileri ve genel duyuruları bu sayfada yer almaktadır."
    )).toBe(false);
  });

  it("does not accept claims made only of generic stop words", () => {
    expect(hasLexicalEvidenceAnchor("Bu ve şu için olan", "Bu ve şu için olan bilgiler")).toBe(false);
  });
});

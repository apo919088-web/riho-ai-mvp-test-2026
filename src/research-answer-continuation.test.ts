import { describe, expect, it } from "vitest";
import {
  appendResearchContinuation,
  shouldContinueResearchAnswer,
} from "./research-answer-continuation";

describe("bounded research answer continuation", () => {
  it("continues when the provider reports a token-limit finish", () => {
    expect(shouldContinueResearchAnswer("length", [], 0)).toBe(true);
    expect(shouldContinueResearchAnswer("max_tokens", [], 0)).toBe(true);
  });

  it("continues when strict validation detects a visibly cut-off ending", () => {
    expect(shouldContinueResearchAnswer(undefined, ["missing_terminal_punctuation"], 0)).toBe(true);
    expect(shouldContinueResearchAnswer(undefined, ["unfinished_ending"], 0)).toBe(true);
  });

  it("continues when a normal model stop omits mandatory report sections", () => {
    expect(shouldContinueResearchAnswer("stop", ["missing_limits_section"], 0)).toBe(true);
    expect(shouldContinueResearchAnswer("stop", ["missing_source_register_heading"], 0)).toBe(true);
    expect(shouldContinueResearchAnswer("stop", ["missing_evidence_status_table"], 0)).toBe(true);
    expect(shouldContinueResearchAnswer("stop", ["empty_source_register"], 0)).toBe(true);
    expect(shouldContinueResearchAnswer("stop", ["required_section_missing"], 0)).toBe(true);
  });

  it("does not retry evidence or citation failures that continuation cannot resolve", () => {
    expect(shouldContinueResearchAnswer("stop", ["missing_official_topic_evidence"], 0)).toBe(false);
    expect(shouldContinueResearchAnswer("stop", ["unsupported_numeric_claim"], 0)).toBe(false);
    expect(shouldContinueResearchAnswer("stop", ["source_register_url_mismatch_source_2"], 0)).toBe(false);
  });

  it("enforces the bounded retry count", () => {
    expect(shouldContinueResearchAnswer("length", [], 2)).toBe(false);
  });

  it("appends a continuation without discarding the existing report", () => {
    expect(appendResearchContinuation("Raporun ilk bölümü", "Raporun devamı."))
      .toBe("Raporun ilk bölümü\n\nRaporun devamı.");
  });

  it("uses a full replacement if the provider repeats the whole completed answer", () => {
    expect(appendResearchContinuation("Yarım rapor", "Tamamlanmış rapor."))
      .toBe("Yarım rapor\n\nTamamlanmış rapor.");
    expect(appendResearchContinuation("Önceki metin", "Önceki metin ve tamamı."))
      .toBe("Önceki metin ve tamamı.");
  });

  it("ignores an empty continuation", () => {
    expect(appendResearchContinuation("Mevcut rapor", "  ")).toBe("Mevcut rapor");
  });
});

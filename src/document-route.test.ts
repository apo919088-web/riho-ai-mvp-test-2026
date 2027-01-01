import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./index";
import type { Env } from "./types";

function makeEnv() {
  const run = vi.fn(async () => ({
    choices: [{ message: { content: "Belgede belirtilen bilgi [PDF SAYFA 1]." } }],
  }));
  const env = {
    AI: { run },
    RESEARCH_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Env;
  return { env, run };
}

function documentRequest(pages: Array<{ pageNumber: number; text: string }>) {
  return new Request("https://riho-preview.example/api/document", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: "Belgedeki ana bilgi nedir?",
      document_title: "Resmî örnek PDF",
      document_url: "https://enerji.gov.tr/ornek.pdf",
      total_pages: 2,
      pages,
      unread_pages: [2],
    }),
  });
}

afterEach(() => vi.restoreAllMocks());

describe("client-submitted PDF document route", () => {
  it("never represents browser-supplied page text as server-verified evidence", async () => {
    const { env, run } = makeEnv();
    const response = await worker.fetch(
      documentRequest([{ pageNumber: 1, text: "İstemcinin gönderdiği ve sunucuda PDF ile karşılaştırılmayan metin." }]),
      env,
    );
    const payload = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(payload.document_status).toBe("client_extracted_unverified");
    expect(payload.trust_level).toBe("client_supplied_unverified");
    expect(payload.usable_as_verified_evidence).toBe(false);
    expect(String(payload.message)).toMatch(/doğrulanmış kanıt değildir/i);
    expect(run).toHaveBeenCalledOnce();
  });

  it("uses server-controlled Browser Run PDF pages when the binding is available", async () => {
    const { env, run } = makeEnv();
    const browserScript = vi.fn(async () => new Response(JSON.stringify({
      success: true,
      result: {
        totalPages: 2,
        pages: [{ pageNumber: 1, text: "Sunucu tarafından indirilen PDF'den çıkarılmış metin." }],
        unreadPages: [2],
      },
    }), {
      status: 200,
      headers: { "content-type": "application/json", "cf-browser-session-id": "pdf-session" },
    }));
    (env as unknown as { BROWSER: unknown }).BROWSER = {
      script: browserScript,
      closeSession: vi.fn(async () => undefined),
    };

    const response = await worker.fetch(
      documentRequest([{ pageNumber: 1, text: "Kullanıcı tarafından değiştirilmiş olabilecek metin." }]),
      env,
    );
    const payload = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(payload.document_status).toBe("server_extracted_partial");
    expect(payload.trust_level).toBe("server_fetched_pdf_browser_run_extracted");
    expect(payload.usable_as_verified_evidence).toBe(false);
    expect(browserScript).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledOnce();
  });

  it("serves the PDF reader page only for official HTTPS government URLs", async () => {
    const { env } = makeEnv();
    const valid = await worker.fetch(
      new Request("https://riho-preview.example/api/pdf-reader?url=" + encodeURIComponent("https://enerji.gov.tr/test.pdf")),
      env,
    );
    const invalid = await worker.fetch(
      new Request("https://riho-preview.example/api/pdf-reader?url=" + encodeURIComponent("https://example.com/test.pdf")),
      env,
    );

    expect(valid.status).toBe(200);
    expect(valid.headers.get("content-security-policy")).toContain("connect-src 'self'");
    expect(await valid.text()).toContain("pdfjsLib.getDocument");
    expect(invalid.status).toBe(403);
  });

  it("rejects duplicate or out-of-order page numbers before model execution", async () => {
    const { env, run } = makeEnv();
    const response = await worker.fetch(
      documentRequest([
        { pageNumber: 2, text: "İkinci sayfa" },
        { pageNumber: 1, text: "Birinci sayfa" },
      ]),
      env,
    );

    expect(response.status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects page numbers beyond the declared PDF length", async () => {
    const { env, run } = makeEnv();
    const response = await worker.fetch(
      documentRequest([{ pageNumber: 3, text: "Geçersiz sayfa" }]),
      env,
    );

    expect(response.status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });
});

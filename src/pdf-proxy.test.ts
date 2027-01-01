import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./index";
import type { Env } from "./types";

const pdfBytes = new TextEncoder().encode("%PDF-1.7\n% RIHO proxy test\n");

function makeEnv(): Env {
  return {
    RESEARCH_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Env;
}

async function requestPdf(range?: string): Promise<Response> {
  const headers = new Headers();
  if (range) headers.set("range", range);
  return worker.fetch(
    new Request("https://riho-preview.example/api/pdf?url=" + encodeURIComponent("https://enerji.gov.tr/test.pdf"), { headers }),
    makeEnv(),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("official PDF proxy HTTP behavior", () => {
  it("forwards a byte-range request and preserves a valid 206 response", async () => {
    const upstreamFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(pdfBytes.slice(0, 8), {
      status: 206,
      headers: {
        "content-type": "application/pdf",
        "content-range": "bytes 0-7/100",
        "content-length": "8",
      },
    }));
    vi.stubGlobal("fetch", upstreamFetch);

    const response = await requestPdf("bytes=0-7");

    expect(upstreamFetch).toHaveBeenCalledOnce();
    expect(new Headers(upstreamFetch.mock.calls[0][1]?.headers).get("range")).toBe("bytes=0-7");
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 0-7/100");
  });

  it("downloads a complete PDF when the client does not send Range", async () => {
    const upstreamFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(pdfBytes, {
      status: 200,
      headers: { "content-type": "application/pdf", "content-length": String(pdfBytes.length) },
    }));
    vi.stubGlobal("fetch", upstreamFetch);

    const response = await requestPdf();

    expect(upstreamFetch).toHaveBeenCalledOnce();
    expect(new Headers(upstreamFetch.mock.calls[0][1]?.headers).has("range")).toBe(false);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("%PDF-1.7");
  });

  it("rejects an unsolicited partial response for a full-file request", async () => {
    const upstreamFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(pdfBytes, {
      status: 206,
      headers: { "content-type": "application/pdf", "content-range": "bytes 0-7/100" },
    }));
    vi.stubGlobal("fetch", upstreamFetch);

    const response = await requestPdf();

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      error: "Unexpected response from official PDF source",
      upstream_status: 206,
    });
  });

  it("reports an upstream 502 without disguising it as a successful PDF", async () => {
    const upstreamFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("Bad Gateway", { status: 502 }));
    vi.stubGlobal("fetch", upstreamFetch);

    const response = await requestPdf();

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      error: "Official PDF could not be downloaded",
      upstream_status: 502,
    });
  });

  it("rejects a PDF larger than 12 MB even when each byte-range chunk is small", async () => {
    const upstreamFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(pdfBytes.slice(0, 8), {
      status: 206,
      headers: {
        "content-type": "application/pdf",
        "content-range": "bytes 0-7/12582913",
        "content-length": "8",
      },
    }));
    vi.stubGlobal("fetch", upstreamFetch);

    const response = await requestPdf("bytes=0-7");

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      error: "Official PDF exceeds the 12 MB extraction limit",
    });
  });

  it("rejects malformed Content-Range metadata rather than trusting chunk length", async () => {
    const upstreamFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(pdfBytes.slice(0, 8), {
      status: 206,
      headers: {
        "content-type": "application/pdf",
        "content-range": "bytes 0-7/*",
        "content-length": "8",
      },
    }));
    vi.stubGlobal("fetch", upstreamFetch);

    const response = await requestPdf("bytes=0-7");

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      error: "Official PDF source returned an invalid byte-range size",
    });
  });
});

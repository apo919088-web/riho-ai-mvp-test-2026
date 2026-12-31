import { describe, expect, it } from "vitest";
import { resolveChatProvider, type ProviderAccessContext } from "./provider-policy";

const permitted: ProviderAccessContext = {
  authenticated: true,
  providerConsentGranted: true,
  budgetAvailable: true,
  allowedProviders: ["cloudflare-workers-ai", "openai"],
};

describe("RIHO provider selection policy", () => {
  it("keeps default and explicit Workers AI requests on the existing provider", () => {
    expect(resolveChatProvider()).toBe("cloudflare-workers-ai");
    expect(resolveChatProvider("cloudflare-workers-ai")).toBe("cloudflare-workers-ai");
  });

  it("rejects a browser-supplied OpenAI preference without trusted server context", () => {
    expect(() => resolveChatProvider("openai", undefined)).toThrow("PROVIDER_AUTHENTICATION_REQUIRED");
  });

  it("fails closed for OpenAI when no verified access context exists", () => {
    expect(() => resolveChatProvider("openai")).toThrow("PROVIDER_AUTHENTICATION_REQUIRED");
  });

  it("requires authentication before external provider use", () => {
    expect(() => resolveChatProvider("openai", {
      ...permitted,
      authenticated: false,
    })).toThrow("PROVIDER_AUTHENTICATION_REQUIRED");
  });

  it("requires explicit provider consent", () => {
    expect(() => resolveChatProvider("openai", {
      ...permitted,
      providerConsentGranted: false,
    })).toThrow("PROVIDER_CONSENT_REQUIRED");
  });

  it("requires an available server-side budget", () => {
    expect(() => resolveChatProvider("openai", {
      ...permitted,
      budgetAvailable: false,
    })).toThrow("PROVIDER_BUDGET_UNAVAILABLE");
  });

  it("requires the provider to be allow-listed for the identity", () => {
    expect(() => resolveChatProvider("openai", {
      ...permitted,
      allowedProviders: ["cloudflare-workers-ai"],
    })).toThrow("PROVIDER_NOT_ALLOWED");
  });

  it("selects OpenAI only when every server-side gate passes", () => {
    expect(resolveChatProvider("openai", permitted)).toBe("openai");
  });

  it("rejects unsupported provider identifiers at runtime", () => {
    expect(() => resolveChatProvider("unknown" as never)).toThrow("UNSUPPORTED_PROVIDER");
  });
});

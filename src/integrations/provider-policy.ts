import type { RihoProviderId } from "./contracts";

export interface ProviderAccessContext {
  /** Must come from RIHO's verified server-side identity layer, never request JSON. */
  authenticated: boolean;
  /** Explicit consent for sending this request to the selected external provider. */
  providerConsentGranted: boolean;
  /** Must reflect a server-side budget check or reservation, not a client value. */
  budgetAvailable: boolean;
  /** Providers enabled for this identity by server-side policy. */
  allowedProviders: readonly RihoProviderId[];
}

export type ProviderPreference = RihoProviderId | undefined;

/**
 * Fail-closed provider selection policy.
 *
 * Anonymous/default traffic stays on the existing Workers AI path. OpenAI
 * requires verified identity, explicit provider consent, an available
 * server-side budget, and an allow-list entry. This function does not perform
 * authentication or reserve funds; its context must be assembled by trusted
 * server code once those systems exist.
 */
export function resolveChatProvider(
  preference: ProviderPreference = undefined,
  access?: ProviderAccessContext,
): RihoProviderId {
  if (preference === undefined || preference === "cloudflare-workers-ai") {
    return "cloudflare-workers-ai";
  }

  if (preference !== "openai") {
    throw new Error("UNSUPPORTED_PROVIDER");
  }

  if (!access?.authenticated) {
    throw new Error("PROVIDER_AUTHENTICATION_REQUIRED");
  }
  if (!access.providerConsentGranted) {
    throw new Error("PROVIDER_CONSENT_REQUIRED");
  }
  if (!access.budgetAvailable) {
    throw new Error("PROVIDER_BUDGET_UNAVAILABLE");
  }
  if (!Array.isArray(access.allowedProviders) || !access.allowedProviders.includes("openai")) {
    throw new Error("PROVIDER_NOT_ALLOWED");
  }

  return "openai";
}

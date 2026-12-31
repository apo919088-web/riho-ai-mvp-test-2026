import type {
  RihoChatRequest,
  RihoChatResult,
  RihoProviderAdapter,
} from "./contracts";

const OPENAI_CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions";
const MAX_MESSAGES = 40;
const MAX_MESSAGE_CHARS = 12_000;
const MAX_TOTAL_CHARS = 48_000;

interface OpenAIChatResponse {
  choices?: Array<{ message?: { content?: unknown } }>;
}

/**
 * Server-side OpenAI API adapter. The API key is supplied by the server
 * environment at construction time and is never returned or logged.
 * This adapter deliberately does not expose an HTTP route or select a model
 * automatically; orchestration, authentication, budgets and user consent
 * must be in place before it is made callable by end users.
 */
export class OpenAIChatAdapter implements RihoProviderAdapter {
  readonly id = "openai" as const;
  readonly capabilities = ["chat.completion"] as const;

  constructor(
    private readonly apiKey: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async completeChat(request: RihoChatRequest): Promise<RihoChatResult> {
    if (!this.apiKey || !this.apiKey.trim()) {
      throw new Error("OPENAI_PROVIDER_NOT_CONFIGURED");
    }
    if (
      !request ||
      typeof request.model !== "string" ||
      !/^[a-zA-Z0-9._:-]{1,120}$/.test(request.model) ||
      !Array.isArray(request.messages) ||
      request.messages.length < 1 ||
      request.messages.length > MAX_MESSAGES
    ) {
      throw new Error("INVALID_PROVIDER_REQUEST");
    }

    let totalChars = 0;
    for (const message of request.messages) {
      if (
        !message ||
        !["system", "user", "assistant"].includes(message.role) ||
        typeof message.content !== "string" ||
        message.content.length < 1 ||
        message.content.length > MAX_MESSAGE_CHARS
      ) {
        throw new Error("INVALID_PROVIDER_MESSAGE");
      }
      totalChars += message.content.length;
    }
    if (totalChars > MAX_TOTAL_CHARS) {
      throw new Error("PROVIDER_REQUEST_TOO_LARGE");
    }

    const maxTokens = request.maxOutputTokens ?? 2048;
    if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 8192) {
      throw new Error("INVALID_PROVIDER_TOKEN_LIMIT");
    }

    const response = await this.fetcher(OPENAI_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        authorization: "Bearer " + this.apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: request.model,
        messages: request.messages,
        max_completion_tokens: maxTokens,
        stream: false,
      }),
    });

    if (!response.ok) {
      // Do not surface upstream bodies: they may contain sensitive diagnostics.
      throw new Error("OPENAI_UPSTREAM_ERROR_" + response.status);
    }

    const payload = await response.json() as OpenAIChatResponse;
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("OPENAI_INVALID_RESPONSE");
    }

    return {
      provider: "openai",
      model: request.model,
      content,
    };
  }
}

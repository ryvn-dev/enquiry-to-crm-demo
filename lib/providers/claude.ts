import Anthropic from "@anthropic-ai/sdk";
import type { EmailMessage } from "../emails.ts";
import type { Extraction } from "../extraction/schema.ts";
import { buildUserMessage } from "../extraction/prompt.ts";
import { GENERAL_SPEC, type ExtractionSpec } from "./spec.ts";
import { ExtractionError, type ExtractionProvider, type ExtractionResult } from "./types.ts";

export const DEFAULT_MODEL = "claude-opus-5-5";
export const EFFORT = "medium" as const;

export type ClaudeRequest = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;

/**
 * Live extraction with the official Anthropic SDK.
 *
 * Structured output: output_config.format with the same JSON Schema the
 * recordings were made with, so the model must return that shape. The reply is
 * still parsed and validated here before anything else uses it.
 *
 * Refusal fallback: server-side fallbacks ("default") are on, so if the model
 * declines on a safety classifier the API retries on a fallback model inside
 * the same call. The model that actually answered is recorded.
 */
export class ClaudeProvider<T = Extraction> implements ExtractionProvider<T> {
  readonly mode = "live" as const;
  private readonly client: Anthropic;
  private readonly model: string;
  private readonly spec: ExtractionSpec<T>;

  constructor(options: { client?: Anthropic; model?: string; spec?: ExtractionSpec<T> } = {}) {
    // With no client passed in, the SDK reads ANTHROPIC_API_KEY from the environment.
    this.client = options.client ?? new Anthropic();
    this.model = options.model ?? DEFAULT_MODEL;
    this.spec = options.spec ?? (GENERAL_SPEC as unknown as ExtractionSpec<T>);
  }

  buildRequest(email: EmailMessage): ClaudeRequest {
    return {
      model: this.model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: this.spec.systemPrompt,
      messages: [{ role: "user", content: buildUserMessage(email) }],
      output_config: {
        effort: EFFORT,
        format: { type: "json_schema", schema: this.spec.jsonSchema },
      },
    };
  }

  async extract(email: EmailMessage): Promise<ExtractionResult<T>> {
    let message: Anthropic.Beta.Messages.BetaMessage;
    try {
      message = await this.client.beta.messages.create(this.buildRequest(email));
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError) {
        throw new ExtractionError("api_error", "The Claude API rejected the API key (401). Check ANTHROPIC_API_KEY.");
      }
      if (error instanceof Anthropic.RateLimitError) {
        throw new ExtractionError("api_error", "The Claude API is rate limiting requests (429). Try again shortly.");
      }
      if (error instanceof Anthropic.APIConnectionError) {
        throw new ExtractionError("api_error", "Could not reach the Claude API (connection error).");
      }
      if (error instanceof Anthropic.APIError) {
        throw new ExtractionError("api_error", `Claude API error ${error.status ?? ""}: ${error.message}`.trim());
      }
      throw error;
    }

    if (message.stop_reason === "refusal") {
      throw new ExtractionError("refused", "The model declined to process this email.");
    }
    if (message.stop_reason === "max_tokens") {
      throw new ExtractionError("truncated", "The model's reply was cut off before the JSON was complete.");
    }

    const text = message.content
      .filter((block): block is Anthropic.Beta.Messages.BetaTextBlock => block.type === "text")
      .map((block) => block.text)
      .join("");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ExtractionError("invalid_output", "The model's reply was not valid JSON.");
    }
    const parsed = this.spec.schema.safeParse(json);
    if (!parsed.success) {
      throw new ExtractionError("invalid_output", `The model's reply does not match the schema: ${parsed.error.message}`);
    }
    return {
      extraction: parsed.data,
      model: message.model,
      producedAt: new Date().toISOString(),
      how: "Live call to the Claude Messages API with structured output",
    };
  }
}

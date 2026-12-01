import path from "node:path";
import { dataDir } from "../paths.ts";
import { ClaudeProvider } from "./claude.ts";
import { CachingProvider } from "./live-cache.ts";
import { ReplayProvider } from "./replay.ts";
import type { ExtractionProvider, ProviderMode } from "./types.ts";

/**
 * Live when ANTHROPIC_API_KEY is set, replay otherwise.
 * EXTRACTION_MODE=replay forces replay even when a key is present.
 */
export function currentMode(): ProviderMode {
  if (process.env.EXTRACTION_MODE === "replay") return "replay";
  return process.env.ANTHROPIC_API_KEY ? "live" : "replay";
}

export function liveModel(): string | undefined {
  return process.env.CLAUDE_MODEL || undefined;
}

let cached: { mode: ProviderMode; provider: ReplayProvider | CachingProvider } | undefined;

export function getProvider(): ReplayProvider | CachingProvider {
  const mode = currentMode();
  if (!cached || cached.mode !== mode) {
    const provider =
      mode === "live"
        ? new CachingProvider(new ClaudeProvider({ model: liveModel() }), path.join(dataDir(), "live-extractions"))
        : new ReplayProvider();
    cached = { mode, provider };
  }
  return cached.provider;
}

export type { ExtractionProvider };

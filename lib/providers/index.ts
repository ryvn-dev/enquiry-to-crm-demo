import path from "node:path";
import { dataDir } from "../paths.ts";
import type { FreightExtraction } from "../freight/schema.ts";
import { FREIGHT_SPEC } from "../freight/spec.ts";
import { ClaudeProvider } from "./claude.ts";
import { CachingProvider } from "./live-cache.ts";
import { ReplayProvider, recordingsDir } from "./replay.ts";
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

let cachedFreight: { mode: ProviderMode; provider: ReplayProvider<FreightExtraction> | CachingProvider<FreightExtraction> } | undefined;

/** Same choice of live or replay as getProvider(), for the freight quote request scenario. */
export function getFreightProvider(): ReplayProvider<FreightExtraction> | CachingProvider<FreightExtraction> {
  const mode = currentMode();
  if (!cachedFreight || cachedFreight.mode !== mode) {
    const provider =
      mode === "live"
        ? new CachingProvider(new ClaudeProvider({ model: liveModel(), spec: FREIGHT_SPEC }), path.join(dataDir(), "live-extractions", "freight"), FREIGHT_SPEC)
        : new ReplayProvider(recordingsDir("freight"), FREIGHT_SPEC);
    cachedFreight = { mode, provider };
  }
  return cachedFreight.provider;
}

export type { ExtractionProvider };

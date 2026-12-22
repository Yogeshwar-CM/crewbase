import type { BotEngine } from "../core/types.js";

/**
 * Errors that mean "this plan or provider can't take the turn right now", as opposed to
 * a bad prompt or a crash. Matching is on the CLI's own error text, which differs by vendor.
 */
const LIMIT_PATTERNS = [
  /usage limit/i,
  /rate[ _-]?limit/i,
  /(?<!disk )\bquota\b/i,
  /too many requests/i,
  /(?<![:\d.])\b(?:429|529)\b(?![:\d])/,
  /limit (?:reached|exceeded|hit)/i,
  /hit (?:your|the) (?:usage |rate |session |weekly |daily )?limit/i,
  /out of (?:credits|tokens|usage)/i,
  /credit balance (?:is )?too low/i,
  /insufficient (?:credits|quota|balance)/i,
  /\boverloaded\b/i,
  /resource[_ ]exhausted/i,
  /capacity (?:exceeded|constraints)/i,
];

export function isLimitError(message: string | null | undefined): boolean {
  if (!message) return false;
  return LIMIT_PATTERNS.some((p) => p.test(message));
}

export function engineLabel(engine: BotEngine): string {
  return engine.model ? `${engine.provider} (${engine.model})` : engine.provider;
}

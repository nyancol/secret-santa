import type { LoggerOptions } from "pino";

/** Pino options shared by app + tests (plain JSON; no pretty transport to keep deps minimal). */
export function buildPinoOptions(logLevel?: string): LoggerOptions {
  const level = logLevel?.trim() || process.env.LOG_LEVEL?.trim() || "info";
  return { level };
}

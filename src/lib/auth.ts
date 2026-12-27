import { randomInt } from "crypto";

/** Server-only (node crypto). Kept out of utils.ts so client bundles do not pull in crypto polyfills. */
export function generateJoinCode(): string {
  return String(randomInt(100000, 1000000));
}

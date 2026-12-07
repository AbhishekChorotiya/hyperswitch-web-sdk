// Reads the sandbox credentials from `apps/playground/.env` (git-ignored; see `.env.example`).
// Variable names match the ReScript demo app, so its `.env` can be copied as is.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const publishableKeyPattern = /^pk_(dev|integ|snd|prd)_[0-9a-f]{32}$/;

/**
 * @typedef {object} SandboxConfig
 * @property {string} publishableKey
 * @property {string} secretKey
 * @property {string} profileId
 * @property {string} serverUrl API origin, for example https://sandbox.hyperswitch.io
 */

/**
 * Returns the sandbox config, or a reason it is unavailable. Values in the process environment
 * win over the file, so CI can pass them as secrets.
 * @param {URL} file
 * @returns {{ config: SandboxConfig } | { reason: string }}
 */
export function readSandboxConfig(file) {
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  /** @param {string} name */
  const read = (name) => (process.env[name] ?? fromFile[name] ?? "").trim();

  const publishableKey = read("HYPERSWITCH_PUBLISHABLE_KEY");
  const secretKey = read("HYPERSWITCH_SECRET_KEY");
  const profileId = read("PROFILE_ID");
  const serverUrl = read("HYPERSWITCH_SERVER_URL") || "https://sandbox.hyperswitch.io";

  if (publishableKey === "" && secretKey === "") {
    return { reason: "no credentials: copy apps/playground/.env.example to .env and fill it in" };
  }
  // SECURITY: the reasons name the variable, never its value.
  if (!publishableKeyPattern.test(publishableKey)) {
    return { reason: "HYPERSWITCH_PUBLISHABLE_KEY is not a publishable key" };
  }
  if (secretKey === "" || secretKey.startsWith("pk_")) {
    return { reason: "HYPERSWITCH_SECRET_KEY is missing or is a publishable key" };
  }
  if (profileId === "") return { reason: "PROFILE_ID is missing" };
  let origin;
  try {
    origin = new URL(serverUrl).origin;
  } catch {
    return { reason: "HYPERSWITCH_SERVER_URL is not a URL" };
  }
  if (!origin.startsWith("https://")) return { reason: "HYPERSWITCH_SERVER_URL must be https" };
  return { config: { publishableKey, secretKey, profileId, serverUrl: origin } };
}

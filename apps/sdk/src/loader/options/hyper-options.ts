import type { HyperOptions } from "@hyperswitch/core/public";
import { IntegrationError } from "@hyperswitch/core/public";
import * as z from "zod/mini";

import { isAllowedApiOrigin } from "../../shared/api-origin.js";

// https only, except http://localhost in development builds (the playground mock backend).
const apiUrl = z.url().check(z.refine((value) => isAllowedApiOrigin(new URL(value).origin)));

const hyperOptionsSchema = z.strictObject({
  profileId: z.optional(z.string().check(z.minLength(1))),
  locale: z.optional(z.string().check(z.minLength(2), z.maxLength(35))),
  apiBaseUrl: z.optional(apiUrl),
  logLevel: z.optional(z.enum(["silent", "error", "warn", "info", "debug"])),
  allowedAppSchemes: z.optional(
    z.array(
      // A custom scheme must not shadow a web or script scheme (doc 09 §7).
      z.string().check(
        z.regex(/^[a-z][a-z0-9+.-]*$/),
        z.refine(
          (scheme) => !["http", "https", "javascript", "data", "blob", "file"].includes(scheme),
        ),
      ),
    ),
  ),
});

// The schema must accept exactly the keys of the public `HyperOptions` type. When they drift,
// `ParsedOptions` becomes `never` and `return result.data` below fails to compile.
type SchemaOptions = z.infer<typeof hyperOptionsSchema>;
type ParsedOptions = [keyof SchemaOptions] extends [keyof HyperOptions]
  ? [keyof HyperOptions] extends [keyof SchemaOptions]
    ? SchemaOptions
    : never
  : never;

/** Validates `Hyper()` options. Unknown keys are rejected so typos surface early. */
export function parseHyperOptions(options: unknown = {}): ParsedOptions {
  const result = hyperOptionsSchema.safeParse(options);
  if (!result.success) {
    const issue = result.error.issues[0];
    const message =
      issue?.code === "unrecognized_keys"
        ? `unknown option \`${issue.keys.join("`, `")}\``
        : `invalid option \`${issue?.path.join(".") ?? ""}\``;
    throw new IntegrationError("invalid_option", `Hyper(): ${message}.`);
  }
  return result.data;
}

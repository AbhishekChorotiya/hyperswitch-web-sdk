import type { HyperOptions } from "@hyperswitch/core/public";
import { IntegrationError } from "@hyperswitch/core/public";
import * as z from "zod/mini";

import { isAllowedApiOrigin } from "../../shared/api-origin.js";

// An origin: https only, except http://localhost in development builds (the playground mock
// backend). A path would be dropped, so it is rejected.
const apiUrl = z.string().check(z.refine(isAllowedApiOrigin));

const hyperOptionsSchema = z.strictObject({
  locale: z.optional(z.string().check(z.minLength(2), z.maxLength(35))),
  apiBaseUrl: z.optional(apiUrl),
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

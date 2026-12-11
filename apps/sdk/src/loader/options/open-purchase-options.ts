// Validates the options object passed to OpenPurchase().
import { type OpenPurchaseOptions, IntegrationError } from "@openpurchase/core/public";
import * as z from "zod/mini";

import { isAllowedApiOrigin } from "../../shared/index.js";

// An allowed API origin (or http://localhost in dev builds); a path would be dropped, so it's rejected.
const apiUrl = z.string().check(z.refine(isAllowedApiOrigin));

const hyperOptionsSchema = z.strictObject({
  locale: z.optional(z.string().check(z.minLength(2), z.maxLength(35))),
  apiBaseUrl: z.optional(apiUrl),
});

// Must accept exactly the keys of public `OpenPurchaseOptions`, or `ParsedOptions` becomes `never` and compilation fails below.
type SchemaOptions = z.infer<typeof hyperOptionsSchema>;
type ParsedOptions = [keyof SchemaOptions] extends [keyof OpenPurchaseOptions]
  ? [keyof OpenPurchaseOptions] extends [keyof SchemaOptions]
    ? SchemaOptions
    : never
  : never;

// Unknown keys are rejected so typos surface early.
export function parseOpenPurchaseOptions(options: unknown = {}): ParsedOptions {
  const result = hyperOptionsSchema.safeParse(options);
  if (!result.success) {
    const issue = result.error.issues[0];
    const message =
      issue?.code === "unrecognized_keys"
        ? `unknown option \`${issue.keys.join("`, `")}\``
        : `invalid option \`${issue?.path.join(".") ?? ""}\``;
    throw new IntegrationError("invalid_option", `OpenPurchase(): ${message}.`);
  }
  return result.data;
}

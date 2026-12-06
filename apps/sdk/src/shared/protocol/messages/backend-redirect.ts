import * as z from "zod/mini";

// The backend renders numbers into the page as quoted strings ('frequency': '{poll_frequency}'),
// so accept both and convert.
const count = z.pipe(
  z.union([z.int(), z.string().check(z.regex(/^\d{1,6}$/))]),
  z.transform(Number),
);

/**
 * Messages posted with `'*'` by the backend's redirect pages to the frame that embeds them
 * (`router/src/core/utils.rs`, doc 05 §4.3). Accepted only through `listenToForeignWindow`,
 * from the API origin. Every URL inside must pass the URL policy before use.
 */
export const backendRedirectMessageSchema = z.union([
  z.object({
    next_action: z.object({
      type: z.literal("redirect_to_url"),
      url: z.string(),
      redirect_mode: z.enum(["required", "if_required"]),
    }),
  }),
  z.object({ openurl_if_required: z.string() }),
  z.object({
    poll_status: z.object({
      poll_id: z.string(),
      frequency: count,
      delay_in_secs: count,
      return_url_with_query_params: z.string(),
    }),
  }),
]);

export type BackendRedirectMessage = z.output<typeof backendRedirectMessageSchema>;

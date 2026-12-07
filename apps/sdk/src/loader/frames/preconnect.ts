/**
 * Adds a `<link rel="preconnect">` once per origin, so frames and API calls start faster.
 * `crossorigin` matches how the connection is used: the API is fetched without credentials,
 * the SDK frame is a navigation, which sends them.
 */
export function preconnect(origin: string, { isAnonymous }: { isAnonymous: boolean }): void {
  if (document.head.querySelector(`link[rel="preconnect"][href="${CSS.escape(origin)}"]`)) return;
  const link = document.createElement("link");
  link.rel = "preconnect";
  link.href = origin;
  if (isAnonymous) link.crossOrigin = "anonymous";
  document.head.append(link);
}

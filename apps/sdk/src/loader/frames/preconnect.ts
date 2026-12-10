// Preconnects to an origin once, so frames and API calls start faster.
export function preconnect(origin: string, { isAnonymous }: { isAnonymous: boolean }): void {
  if (document.head.querySelector(`link[rel="preconnect"][href="${CSS.escape(origin)}"]`)) return;
  const link = document.createElement("link");
  link.rel = "preconnect";
  link.href = origin;
  // `crossorigin` must match usage: anonymous for the API fetch, omitted for the SDK frame's navigation (which sends credentials).
  if (isAnonymous) link.crossOrigin = "anonymous";
  document.head.append(link);
}

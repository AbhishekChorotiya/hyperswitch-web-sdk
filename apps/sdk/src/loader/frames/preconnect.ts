/** Adds a `<link rel="preconnect">` once per origin, so frames and API calls start faster. */
export function preconnect(origin: string): void {
  if (document.head.querySelector(`link[rel="preconnect"][href="${CSS.escape(origin)}"]`)) return;
  const link = document.createElement("link");
  link.rel = "preconnect";
  link.href = origin;
  link.crossOrigin = "anonymous";
  document.head.append(link);
}

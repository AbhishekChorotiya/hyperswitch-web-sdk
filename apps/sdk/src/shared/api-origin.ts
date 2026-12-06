/**
 * True for an origin the SDK may call the API on: https, or http on localhost in development
 * builds (the playground mock backend).
 *
 * SECURITY: checked in the loader (merchant input) and again in the controller, which sends the
 * credential to this origin.
 */
export function isAllowedApiOrigin(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.origin !== value.replace(/\/+$/, "")) return false;
  if (url.protocol === "https:") return true;
  return (
    __HS_ALLOW_LOCAL_API__ &&
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  );
}

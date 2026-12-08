/**
 * True for an origin the SDK may call the API on: one of this build's `HS_API_ORIGINS`, or http
 * on localhost in development builds (the playground mock backend).
 *
 * SECURITY: checked in the loader (merchant input) and again in the controller, which sends the
 * credential to this origin. The host page chooses `apiBaseUrl`, so accepting any https origin
 * would let a script on that page send card data to its own server (doc 09 T15).
 */
export function isAllowedApiOrigin(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.origin !== value.replace(/\/+$/, "")) return false;
  if (Object.values(__HS_API_ORIGINS__).includes(url.origin)) return true;
  return (
    __HS_ALLOW_LOCAL_API__ &&
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  );
}

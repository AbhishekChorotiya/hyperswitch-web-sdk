// Values shared by the playground server, the mock backend and capture.ts.
export const MOCK_PUBLISHABLE_KEY = "pk_snd_0123456789abcdef0123456789abcdef"; // gitleaks:allow
export const MOCK_SECRET_KEY = "snd_mockPlaygroundSecretKey0001"; // gitleaks:allow
export const MOCK_PROFILE_ID = "pro_mockPlayground0001";
export const MOCK_MERCHANT_ID = "merchant_mock_0001";
export const MOCK_ORGANIZATION_ID = "org_mockOrganization01";

export const SDK_ORIGIN = "http://localhost:9050";
export const PLAYGROUND_ORIGIN = "http://localhost:5252";
// The same server reached through another host name: a different origin, so the ACS and 3DS method pages are really cross-origin.
export const ACS_ORIGIN = "http://127.0.0.1:5252";

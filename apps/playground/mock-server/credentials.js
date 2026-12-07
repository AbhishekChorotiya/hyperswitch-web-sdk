// Fixed credentials of the mock merchant. Shared by the mock backend and the merchant server.
// Not secrets: the mock listens on loopback only and accepts nothing else.

export const MOCK_MERCHANT_ID = "merchant_mock_0001";
export const MOCK_PROFILE_ID = "pro_mockPlayground0001";
export const MOCK_PUBLISHABLE_KEY = "pk_snd_0123456789abcdef0123456789abcdef"; // gitleaks:allow
export const MOCK_SECRET_KEY = "snd_mockPlaygroundSecretKey0001"; // gitleaks:allow

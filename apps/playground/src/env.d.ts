// Declares the Vite env variables the playground's browser code reads.
/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_HS_SDK_ORIGIN: string;
  readonly VITE_HS_SDK_VERSION: string;
}

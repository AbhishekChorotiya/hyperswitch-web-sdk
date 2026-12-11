// Declares the Vite env variables the playground's browser code reads.
/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_OP_SDK_ORIGIN: string;
  readonly VITE_OP_SDK_VERSION: string;
}

"use client";

import { useEffect } from "react";

// SECURITY: the server already read the client secret; drop it from the address bar and history.
export function DropSecretFromUrl(): null {
  useEffect(() => {
    history.replaceState(null, "", location.pathname);
  }, []);
  return null;
}

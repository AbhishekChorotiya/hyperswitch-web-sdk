// One credential per controller frame: a second engine or retrieval would leak and mix state with the first.
import { IntegrationError } from "@openpurchase/core/public";

export function createCredentialClaim(): (message: string) => void {
  let isClaimed = false;
  return (message) => {
    if (isClaimed) throw new IntegrationError("invalid_option", message);
    isClaimed = true;
  };
}

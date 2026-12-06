import { IntegrationError, loadHyper } from "@hyperswitch/hyper-js";

const form = document.querySelector<HTMLFormElement>("#hyper-form");
const output = document.querySelector<HTMLPreElement>("#output");

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = new FormData(form).get("publishableKey");
  const publishableKey = typeof value === "string" ? value.trim() : "";
  if (output) output.textContent = "Loading…";

  loadHyper(publishableKey, { sdkOrigin: import.meta.env.VITE_HS_SDK_ORIGIN, version: "0.0.0" })
    .then((hyper) => {
      if (output) output.textContent = JSON.stringify({ version: hyper?.version }, null, 2);
    })
    .catch((error: unknown) => {
      const message =
        error instanceof IntegrationError ? `${error.code}: ${error.message}` : String(error);
      if (output) output.textContent = message;
    });
});

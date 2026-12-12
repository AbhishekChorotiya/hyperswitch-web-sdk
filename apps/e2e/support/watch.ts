// Page-level watchers shared by the example specs.
import { type Page, type Request } from "@playwright/test";

/** Mock E1 (payment methods list): GET /payments/<id>/client on the mock backend. */
const E1_PATH = /^\/payments\/[^/]+\/client$/;

/** Counts E1 GETs from the page and its frames. */
export function countListRequests(page: Page): () => number {
  let count = 0;
  const isList = (request: Request): boolean => {
    if (request.method() !== "GET") return false;
    const url = new URL(request.url());
    return url.origin === "http://localhost:5252" && E1_PATH.test(url.pathname);
  };
  page.on("request", (request) => {
    if (isList(request)) count += 1;
  });
  return () => count;
}

export interface PageProblems {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly cspViolations: () => Promise<string[]>;
}

/** Collects console errors, uncaught page errors and `securitypolicyviolation` events of the top document. */
export async function watchProblems(page: Page): Promise<PageProblems> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });
  await page.addInitScript(() => {
    const violations: string[] = [];
    Object.defineProperty(window, "__cspViolations", { value: violations });
    document.addEventListener("securitypolicyviolation", (event) => {
      violations.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  return {
    consoleErrors,
    pageErrors,
    cspViolations: () =>
      page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations),
  };
}

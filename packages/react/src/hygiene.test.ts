// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const sources = readdirSync(import.meta.dirname, { withFileTypes: true })
  .filter(
    (entry) =>
      entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.test(-d)?\.tsx?$/.test(entry.name),
  )
  .map((entry) => ({
    name: entry.name,
    code: readFileSync(join(import.meta.dirname, entry.name), "utf8"),
  }));

describe("source hygiene", () => {
  it("reads sources", () => {
    expect(sources.length).toBeGreaterThan(5);
  });

  it("never logs", () => {
    for (const { name, code } of sources) expect(code, name).not.toMatch(/\bconsole\./);
  });

  it("puts no credential in an error message", () => {
    for (const { name, code } of sources) {
      for (const [, message] of code.matchAll(/new Error\(([^)]*)\)/g)) {
        expect(message, name).not.toMatch(/clientSecret|sdkAuthorization|secret|\$\{/i);
      }
    }
  });

  it("uses no browser globals and no react-dom", () => {
    for (const { name, code } of sources) {
      expect(code, name).not.toMatch(/(?<![.\w"-])(window|document|navigator)\./);
      expect(code, name).not.toMatch(/from "react-dom/);
    }
  });
});

import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

/**
 * Library build for a published package (doc 29 §7.1): ESM (`.js`) + CJS (`.cjs`),
 * one output file per source module, dependencies left external.
 *
 * @param {{ entry: Record<string, string>, define?: Record<string, string> }} options
 *   `entry`: output name (`public/index`) → source file
 */
export function defineLibraryConfig({ entry, define }) {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const dependencies = Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies });

  return defineConfig({
    define,
    build: {
      target: "es2022",
      minify: false,
      lib: {
        entry,
        formats: ["es", "cjs"],
        fileName: (format, entryName) => `${entryName}.${format === "es" ? "js" : "cjs"}`,
      },
      rolldownOptions: {
        external: (id) => dependencies.some((name) => id === name || id.startsWith(`${name}/`)),
        output: { preserveModules: true, preserveModulesRoot: "src" },
      },
    },
  });
}

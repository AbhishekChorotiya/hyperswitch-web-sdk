// Minimal `import/resolver` (interface v2) for eslint-plugin-boundaries. Sources use NodeNext
// `.js` specifiers for `.ts` files, which the default Node resolver cannot find. Package imports
// stay unresolved, so boundaries treats them as external and does not check them.
import { statSync } from "node:fs";
import { dirname, resolve as resolvePath } from "node:path";

export const interfaceVersion = 2;

/**
 * @param {string} source
 * @param {string} file
 * @returns {{ found: boolean, path?: string }}
 */
export function resolve(source, file) {
  if (!source.startsWith(".")) return { found: false };
  const base = resolvePath(dirname(file), source);
  const typescript = base.replace(/\.(m|c)?js(x?)$/, ".$1ts$2");
  const path = [base, typescript].find(isFile);
  return path ? { found: true, path } : { found: false };
}

/** @param {string} path */
function isFile(path) {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

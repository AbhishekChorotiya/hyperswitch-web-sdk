import { posix } from "node:path";

import { ASTUtils, ESLintUtils } from "@typescript-eslint/utils";

/** @import { TSESLint, TSESTree } from "@typescript-eslint/utils" */

const DOCS_URL =
  "https://github.com/AbhishekChorotiya/hyperswitch-web-sdk/blob/main/docs/20-developer-experience.md#2-tooling";

export const createRule = ESLintUtils.RuleCreator(() => DOCS_URL);

/** Schema of the `{ allowedFiles }` option shared by the file-scoped rules. */
export const allowedFilesSchema = {
  type: "object",
  properties: {
    allowedFiles: {
      type: "array",
      items: { type: "string" },
      description: "Globs of files where the pattern is allowed.",
    },
  },
  additionalProperties: false,
};

// A relative glob matches the end of the path (`src/shared/**` is read as `**/src/shared/**`), so
// the result does not depend on the directory ESLint runs from.
/**
 * Whether `filename` matches one of `globs`.
 * @param {string} filename
 * @param {readonly string[]} globs
 */
export function isFileAllowed(filename, globs) {
  const file = filename.replaceAll("\\", "/");
  return globs.some((glob) =>
    posix.matchesGlob(file, glob.startsWith("/") || glob.startsWith("**/") ? glob : `**/${glob}`),
  );
}

/**
 * Whether the identifier refers to a global (not shadowed by a local declaration).
 * @param {Readonly<TSESLint.RuleContext<string, readonly unknown[]>>} context
 * @param {TSESTree.Identifier} node
 */
export function isGlobalReference(context, node) {
  const variable = ASTUtils.findVariable(context.sourceCode.getScope(node), node);
  return variable === null || variable.defs.length === 0;
}

const WINDOW_NAMES = new Set(["window", "self", "globalThis"]);

/**
 * Whether the node is the global `window`, `self` or `globalThis`.
 * @param {Readonly<TSESLint.RuleContext<string, readonly unknown[]>>} context
 * @param {TSESTree.Node} node
 */
export function isWindow(context, node) {
  return (
    node.type === "Identifier" && WINDOW_NAMES.has(node.name) && isGlobalReference(context, node)
  );
}

/**
 * The static property name of a member expression (`a.b`, `a["b"]`), or `null`.
 * @param {Readonly<TSESLint.RuleContext<string, readonly unknown[]>>} context
 * @param {TSESTree.MemberExpression | TSESTree.Property} node
 */
export function propertyName(context, node) {
  return ASTUtils.getPropertyName(node, context.sourceCode.getScope(node));
}

/**
 * The value of an expression when it is known statically (literals, `const` bindings), or
 * `undefined`.
 * @param {Readonly<TSESLint.RuleContext<string, readonly unknown[]>>} context
 * @param {TSESTree.Node} node
 */
export function staticValue(context, node) {
  return ASTUtils.getStaticValue(node, context.sourceCode.getScope(node))?.value;
}

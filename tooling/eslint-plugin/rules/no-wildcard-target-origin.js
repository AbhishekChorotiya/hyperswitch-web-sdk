import { createRule, propertyName, staticValue } from "../utils.js";

/** @import { TSESLint, TSESTree } from "@typescript-eslint/utils" */

/**
 * Bans `postMessage(message, "*")` and `postMessage(message, { targetOrigin: "*" })`.
 * A wildcard sends the message to whatever document is in the target window, which may
 * have navigated to another origin (doc 09, doc 05).
 */
export const noWildcardTargetOrigin = createRule({
  name: "no-wildcard-target-origin",
  meta: {
    type: "problem",
    docs: { description: "Disallow `postMessage` with a `*` target origin." },
    messages: {
      wildcard: "Send to an exact targetOrigin, never '*' (doc 09).",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const name =
          node.callee.type === "Identifier"
            ? node.callee.name
            : node.callee.type === "MemberExpression"
              ? propertyName(context, node.callee)
              : null;
        if (name !== "postMessage") return;
        const target = node.arguments[1];
        if (target && isWildcard(context, target)) {
          context.report({ node: target, messageId: "wildcard" });
        }
      },
    };
  },
});

/**
 * @param {Readonly<TSESLint.RuleContext<string, readonly unknown[]>>} context
 * @param {TSESTree.CallExpressionArgument} node
 */
function isWildcard(context, node) {
  if (node.type === "SpreadElement") return false;
  if (node.type === "ObjectExpression") {
    return node.properties.some(
      (property) =>
        property.type === "Property" &&
        propertyName(context, property) === "targetOrigin" &&
        staticValue(context, property.value) === "*",
    );
  }
  const value = staticValue(context, node);
  if (value === "*") return true;
  return (
    typeof value === "object" &&
    value !== null &&
    "targetOrigin" in value &&
    value.targetOrigin === "*"
  );
}

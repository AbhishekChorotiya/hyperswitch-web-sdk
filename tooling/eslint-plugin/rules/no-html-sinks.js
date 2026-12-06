import { createRule, isGlobalReference, isWindow, propertyName, staticValue } from "../utils.js";

/** @import { TSESLint, TSESTree } from "@typescript-eslint/utils" */

const HTML_PROPERTIES = new Set(["innerHTML", "outerHTML"]);
const DOCUMENT_WRITES = new Set(["write", "writeln"]);
const STRING_TIMERS = new Set(["setTimeout", "setInterval"]);

/**
 * Bans APIs that parse a string as HTML or code (doc 09 §5, Trusted Types). Build DOM with
 * `createElement` and `textContent`; pass functions to timers.
 */
export const noHtmlSinks = createRule({
  name: "no-html-sinks",
  meta: {
    type: "problem",
    docs: { description: "Disallow APIs that parse strings as HTML or code." },
    messages: {
      htmlProperty: "Do not assign {{name}}; build nodes and set textContent (doc 09).",
      insertAdjacentHtml:
        "Do not use insertAdjacentHTML; build nodes and set textContent (doc 09).",
      documentWrite: "Do not use document.{{name}} (doc 09).",
      dangerouslySetInnerHtml: "Do not use dangerouslySetInnerHTML (doc 09).",
      eval: "Do not use eval (doc 09).",
      functionConstructor: "Do not use the Function constructor (doc 09).",
      stringTimer: "Pass a function to {{name}}, not a string (doc 09).",
    },
    schema: [],
  },
  create(context) {
    return {
      AssignmentExpression(node) {
        if (node.left.type !== "MemberExpression") return;
        const name = propertyName(context, node.left);
        if (name !== null && HTML_PROPERTIES.has(name)) {
          context.report({ node: node.left, messageId: "htmlProperty", data: { name } });
        }
      },
      CallExpression(node) {
        const callee = unwrapGlobal(context, node.callee);
        if (callee === null) return;
        const { name, object } = callee;

        if (name === "insertAdjacentHTML" && object !== null) {
          context.report({ node, messageId: "insertAdjacentHtml" });
        } else if (DOCUMENT_WRITES.has(name) && object !== null && isDocument(context, object)) {
          context.report({ node, messageId: "documentWrite", data: { name } });
        } else if (object === null && name === "eval") {
          context.report({ node, messageId: "eval" });
        } else if (object === null && name === "Function") {
          context.report({ node, messageId: "functionConstructor" });
        } else if (object === null && STRING_TIMERS.has(name)) {
          const first = node.arguments[0];
          if (first && isStringLike(context, first)) {
            context.report({ node: first, messageId: "stringTimer", data: { name } });
          }
        }
      },
      NewExpression(node) {
        const callee = unwrapGlobal(context, node.callee);
        if (callee?.object === null && callee.name === "Function") {
          context.report({ node, messageId: "functionConstructor" });
        }
      },
      JSXAttribute(node) {
        if (node.name.type === "JSXIdentifier" && node.name.name === "dangerouslySetInnerHTML") {
          context.report({ node, messageId: "dangerouslySetInnerHtml" });
        }
      },
    };
  },
});

/**
 * Splits a callee into its name and object. `window.eval`, `self.setTimeout` and
 * `globalThis.Function` are reported with `object: null`, like the bare global.
 * @param {Readonly<TSESLint.RuleContext<string, readonly unknown[]>>} context
 * @param {TSESTree.Expression} callee
 * @returns {{ name: string, object: TSESTree.Expression | null } | null}
 */
function unwrapGlobal(context, callee) {
  if (callee.type === "Identifier") {
    return isGlobalReference(context, callee) ? { name: callee.name, object: null } : null;
  }
  if (callee.type !== "MemberExpression") return null;
  const name = propertyName(context, callee);
  if (name === null) return null;
  return { name, object: isWindow(context, callee.object) ? null : callee.object };
}

/**
 * `document`, `window.document`, `iframe.contentDocument`, `frame.document`.
 * @param {Readonly<TSESLint.RuleContext<string, readonly unknown[]>>} context
 * @param {TSESTree.Expression} node
 */
function isDocument(context, node) {
  if (node.type === "Identifier") return node.name === "document";
  if (node.type !== "MemberExpression") return false;
  const name = propertyName(context, node);
  return name === "document" || name === "contentDocument";
}

/**
 * @param {Readonly<TSESLint.RuleContext<string, readonly unknown[]>>} context
 * @param {TSESTree.CallExpressionArgument} node
 */
function isStringLike(context, node) {
  if (node.type === "TemplateLiteral") return true;
  if (node.type === "Literal") return typeof node.value === "string";
  if (node.type === "BinaryExpression" && node.operator === "+") {
    return isStringLike(context, node.left) || isStringLike(context, node.right);
  }
  return typeof staticValue(context, node) === "string";
}

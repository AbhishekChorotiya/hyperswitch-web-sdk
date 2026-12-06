import {
  allowedFilesSchema,
  createRule,
  isFileAllowed,
  isGlobalReference,
  propertyName,
  staticValue,
} from "../utils.js";

/** @import { TSESLint, TSESTree } from "@typescript-eslint/utils" */

const GLOBAL_NAMES = new Set(["self", "globalThis"]);

/**
 * Window `message` listeners must live in the protocol helpers, which check origin, source and
 * schema (doc 05, doc 09). Flags `addEventListener("message", …)` and `onmessage = …` when the
 * target is `window` (any identifier with that name), the global `self` or `globalThis`, or no
 * object at all (`addEventListener(…)` on the global scope). `MessagePort` listeners
 * (`port.onmessage`, `port.addEventListener`) are not flagged: a port is already a private,
 * authenticated channel.
 */
export const messageListenerRequiresHelper = createRule({
  name: "message-listener-requires-helper",
  meta: {
    type: "problem",
    docs: { description: "Allow window `message` listeners only in the protocol helpers." },
    messages: {
      listener:
        "Listen for window messages through the protocol helpers, which check origin, source and schema (doc 05).",
    },
    schema: [allowedFilesSchema],
    defaultOptions: [{ allowedFiles: [] }],
  },
  create(context, [{ allowedFiles = [] }]) {
    if (isFileAllowed(context.filename, allowedFiles)) return {};
    return {
      CallExpression(node) {
        if (!isWindowListener(context, node.callee, "addEventListener")) return;
        const type = node.arguments[0];
        if (type && staticValue(context, type) === "message") {
          context.report({ node, messageId: "listener" });
        }
      },
      AssignmentExpression(node) {
        if (isWindowListener(context, node.left, "onmessage")) {
          context.report({ node: node.left, messageId: "listener" });
        }
      },
    };
  },
});

/**
 * Whether `node` is `<window>.<name>` or the global `<name>`.
 * @param {Readonly<TSESLint.RuleContext<string, readonly unknown[]>>} context
 * @param {TSESTree.Node} node
 * @param {string} name
 */
function isWindowListener(context, node, name) {
  if (node.type === "Identifier") return node.name === name && isGlobalReference(context, node);
  if (node.type !== "MemberExpression" || propertyName(context, node) !== name) return false;
  const object = node.object;
  if (object.type !== "Identifier") return false;
  if (object.name === "window") return true;
  return GLOBAL_NAMES.has(object.name) && isGlobalReference(context, object);
}

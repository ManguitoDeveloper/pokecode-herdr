import { partsOf } from "./user-bubble.js";

export const CARD_LABELS = Object.freeze({
  copySelection: "Copy selection",
  copy: "Copy",
  copyOutput: "Copy output",
  reuse: "Reuse",
});

const copying = (label, text) => (text ? { label, text } : null);

/** @type {Record<string, (item: CardItem) => { label: string, text: string } | null>} */
const COPY_BY_TYPE = {
  user: (item) => copying(CARD_LABELS.copy, partsOf(item).text),
  text: (item) => (item.open === true ? null : copying(CARD_LABELS.copy, item.md)),
  tool: (item) => {
    if (item.name === "Bash" && item.running !== true)
      return copying(CARD_LABELS.copy, item.output);
    return copying(CARD_LABELS.copyOutput, item.output);
  },
  shell: (item) => {
    if (item.running === true) return null;
    return copying(CARD_LABELS.copy, [item.stdout, item.stderr].filter(Boolean).join("\n"));
  },
  command: (item) => copying(CARD_LABELS.copy, item.output),
};

function selectionItem(item, context) {
  const selection = context.selection ?? null;
  if (selection === null || selection.id !== item.id || selection.text === "") return [];
  return [
    {
      id: "copy-selection",
      label: CARD_LABELS.copySelection,
      run: (cx) => cx.write_to_clipboard(selection.text),
    },
  ];
}

function copyItem(item, context) {
  const found = COPY_BY_TYPE[item.type]?.(item) ?? null;
  if (found === null) return [];
  return [
    {
      id: "copy",
      label: found.label,
      run: (cx) => {
        cx.write_to_clipboard(found.text);
        context.handlers?.copied?.(item.id, cx);
      },
    },
  ];
}

function reuseItem(item, context) {
  if (item.type !== "user" || context.readOnly === true) return [];
  const { text } = partsOf(item);
  return [
    {
      id: "reuse",
      label: CARD_LABELS.reuse,
      run: (cx) => context.handlers?.reuse?.(text, cx, item.attached, item.id),
    },
  ];
}

/**
 * @typedef {{
 *   id: string,
 *   type: string,
 *   open?: boolean,
 *   md?: string,
 *   name?: string,
 *   running?: boolean,
 *   output?: string,
 *   stdout?: string,
 *   stderr?: string,
 * }} CardItem
 */

/**
 * @param {CardItem} item
 * @param {{ selection?: { id: string, text: string } | null, readOnly?: boolean, handlers?: any }} context
 */
export function cardMenu(item, context) {
  if (item.type === "text" && item.open === true) return [];
  return [...selectionItem(item, context), ...copyItem(item, context), ...reuseItem(item, context)];
}

export const hasCardMenu = (type) => Object.hasOwn(COPY_BY_TYPE, type);

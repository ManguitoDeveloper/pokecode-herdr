import { canCompose } from "./composer.model.js";
import { isEmpty } from "./controllers/draft.js";
import { hold } from "./controllers/held.js";
import { setText } from "./controllers/text.js";

export const EDITS = {
  image: (composer, edit) => composer.addImage(edit.path),
  mention: (composer, edit) => composer.addFile(edit.path, edit.relative),
  link: (composer, edit) => composer.addLink(edit.url, edit.title),
  text: (composer, edit) => composer.addText(edit.text),
};

function picker(kind) {
  return (composer, cx) => {
    if (canCompose(composer.props)) composer.openPicker(kind, cx);
  };
}

function refill(composer, back, cx) {
  setText(composer, back.text, back.text.length, cx);
  for (const path of back.images ?? []) composer.addImage(path);
  cx.notify();
}

export const INBOX = {
  focus: (composer) => composer.state.focus(),
  insert: (composer, cx, text) => composer.insertAtStart(text, cx),
  append: (composer, cx, text) => {
    const held = composer.state.value();
    if (`\n${held}\n`.includes(`\n${text}\n`)) return composer.state.focus();
    const next = held === "" ? text : `${held}\n${text}`;
    setText(composer, next, next.length, cx);
    composer.state.focus();
    cx.notify();
  },
  returned: (composer, cx, back) => {
    if (composer.props.chat !== back.chat || !isEmpty(composer)) return;
    refill(composer, back, cx);
    back.taken();
    hold(composer, composer.props.chat, back.kept);
  },
  reuse: (composer, cx, back) => {
    if (!isEmpty(composer)) return composer.state.focus();
    refill(composer, back, cx);
    composer.state.focus();
    back.taken?.();
    hold(composer, composer.props.chat, back.kept);
  },
  model: picker("model"),
  effort: picker("effort"),
  "voice-cancel": (composer, cx) => composer.voice.cancel(cx),
};

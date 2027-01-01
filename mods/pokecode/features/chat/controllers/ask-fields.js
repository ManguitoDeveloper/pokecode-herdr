/** @import { Chat } from "../chat.js" */
import { trackText } from "../../../shared/ui/text-focus.js";
import { ASK_INPUTS } from "../chat.constants.js";

/** @param {Chat} chat */
function trackCardField(chat, input, drawn) {
  let card = null;
  const onScreen = () => chat.props.open && (chat.props.page ?? "chat") === "chat";
  trackText(input, {
    changed: (focused) => {
      if (focused) card = chat.askUi.id;
    },
    shown: () => card === chat.askUi.id && onScreen() && drawn(chat.askUi),
  });
}

/** @param {Chat} chat */
export function trackCardFields(chat) {
  for (const name of ASK_INPUTS) trackCardField(chat, chat.inputs[name], (ui) => ui.stage === name);
  const onPage = (ui, q) => ui.stage === "choose" && ui.page === q;
  chat.inputs.other.forEach((input, q) =>
    trackCardField(chat, input, (ui) => onPage(ui, q) && ui.form?.other[q] === true)
  );
  chat.inputs.notes.forEach((input, q) => trackCardField(chat, input, (ui) => onPage(ui, q)));
}

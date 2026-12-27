import { View } from "gpui-kit";
import { recordMotion } from "../../../shared/ui/pulse.js";
import { itemContext, itemLocal } from "../controllers/item-context.js";
import { renderItem } from "./cards.js";

export class ChatRow extends View {
  init(props) {
    this.props = props;
    this.local = itemLocal(props.chat);
  }

  update(props) {
    this.props = props;
  }

  render() {
    const { chat, item, ids } = this.props;
    return recordMotion(chat.moving, item.id, () =>
      renderItem(item, itemContext(chat, ids, this.local))
    );
  }
}

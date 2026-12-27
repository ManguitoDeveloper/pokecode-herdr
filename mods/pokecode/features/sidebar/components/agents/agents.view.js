import { menuLayer } from "../../../../shared/ui/menu-layer.js";
import { menuList } from "../../../../shared/ui/menu-list.js";
import { rowActions } from "./agents.model.js";

const AGENT_MENU_ID = "agent-menu";

function agentMenu(row, paint, model, handlers) {
  return menuList({
    id: `agent-menu-${row.key}`,
    items: rowActions(row),
    index: model.menu.index ?? 0,
    paint,
    look: model.look,
    focus: model.menuFocus,
    onPick: (item, cx) => handlers?.onAction?.(item.id, row, cx),
    onKey: (event, cx) => handlers?.onKey?.(event, cx),
    onDismiss: (cx) => handlers?.onMenu?.(null, cx),
  });
}

export function anchoredAgentMenu({ row, trigger, paint, model, handlers }) {
  return menuLayer({
    id: AGENT_MENU_ID,
    trigger,
    content: agentMenu(row, paint, model, handlers),
  });
}

export function pointerAgentMenu({ row, origin, paint, model, handlers }) {
  return menuLayer({
    id: AGENT_MENU_ID,
    at: model.menu.at,
    origin,
    content: agentMenu(row, paint, model, handlers),
  });
}

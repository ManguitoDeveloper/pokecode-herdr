export const CHIP_LABELS = Object.freeze({
  rename: "Rename",
  showTerminal: "Show terminal",
  openInTerminal: "Open in terminal",
  close: "Close",
});

function terminalItem(chip, { handlers, dockable }) {
  if (chip.kind === "chat")
    return [
      {
        id: "terminal",
        label: CHIP_LABELS.openInTerminal,
        run: (cx) => handlers.terminal?.(chip, cx),
      },
    ];
  if (!dockable) return [];
  return [
    {
      id: "show-terminal",
      label: CHIP_LABELS.showTerminal,
      run: (cx) => handlers.openTerminal?.(chip, cx),
    },
  ];
}

function renameItem(chip, { rename }) {
  if (chip.renamable !== true) return [];
  return [{ id: "rename", label: CHIP_LABELS.rename, run: () => rename.start(chip) }];
}

/**
 * @param {{ kind: string, renamable?: boolean }} chip
 * @param {{ handlers: any, rename: { start: (chip: any) => void }, dockable: boolean }} env
 */
export function chipMenu(chip, env) {
  return [
    ...renameItem(chip, env),
    ...terminalItem(chip, env),
    { id: "close", label: CHIP_LABELS.close, run: (cx) => env.handlers.close?.(chip, cx) },
  ];
}

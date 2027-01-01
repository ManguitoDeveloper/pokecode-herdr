const SCREEN_COMMANDS = new Set([
  "permissions",
  "allowed-tools",
  "plugin",
  "plugins",
  "hooks",
  "status",
  "help",
  "cost",
  "resume",
  "login",
  "memory",
]);

const COMMAND = /^\/([a-z-]+)(?:\s|$)/;

export function screenCommand(text) {
  const name = COMMAND.exec(text ?? "")?.[1];
  return SCREEN_COMMANDS.has(name) ? `/${name}` : null;
}

export function offersCommand(reply, command) {
  if (!reply) return false;
  const name = command.slice(1);
  return (reply.commands ?? []).some(
    (entry) => entry.name === name || entry.aliases?.includes(name)
  );
}

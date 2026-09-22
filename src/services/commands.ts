export type Command = {
  id: string;
  title: string | (() => string);
  key?: string;
  run: () => void | Promise<void>;
};

const commands = new Map<string, Command>();

export function registerCommand(command: Command) {
  commands.set(command.id, command);
}

export function listCommands(): Command[] {
  return [...commands.values()];
}

export async function execute(id: string) {
  const command = commands.get(id);
  if (!command) return;
  await command.run();
}

export function matchKey(event: KeyboardEvent): string | null {
  const parts: string[] = [];
  if (event.metaKey || event.ctrlKey) parts.push("Mod");
  if (event.shiftKey) parts.push("Shift");
  if (event.altKey) parts.push("Alt");
  const key = event.key.length === 1 ? event.key.toUpperCase() : event.key;
  if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) return null;
  parts.push(key);
  return parts.join("+");
}

export function commandForKey(chord: string): Command | undefined {
  return [...commands.values()].find((command) => command.key === chord);
}

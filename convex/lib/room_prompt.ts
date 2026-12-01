export const NO_REPLY = "NO_REPLY";

export type RoomAgentRef = { id: string; name: string };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Finds which agents a message @mentions. Longest names match first so "@Copy Writer" beats "@Copy". */
export function parseMentions(content: string, agents: RoomAgentRef[]): string[] {
  const found: string[] = [];
  let remaining = content;
  const byLength = [...agents].sort((a, b) => b.name.length - a.name.length);
  for (const agent of byLength) {
    const name = agent.name.trim();
    if (!name) continue;
    const pattern = new RegExp(`(^|[^\\w])@${escapeRegExp(name)}(?![\\w])`, "i");
    if (!pattern.test(remaining)) continue;
    found.push(agent.id);
    // Blank out the match so a shorter, overlapping name cannot match the same text.
    remaining = remaining.replace(new RegExp(`@${escapeRegExp(name)}(?![\\w])`, "gi"), " ");
  }
  return found;
}

/** Room-specific rules appended to an agent's own system prompt. */
export function buildRoomBlock({
  roomName,
  selfName,
  agents,
}: {
  roomName: string;
  selfName: string;
  agents: { name: string; description: string }[];
}): string {
  const roster = agents
    .map((a) => `- ${a.name}${a.name === selfName ? " (you)" : ""}${a.description ? `: ${a.description}` : ""}`)
    .join("\n");
  return [
    `## Project / Shared room: ${roomName}`,
    "You are working in a dedicated project room with people and other AI agents. AI agents on this project:",
    roster,
    "",
    'Messages from others appear as "[Name]: text". Reply as yourself and never start with a "[Name]:" prefix.',
    "- Reply when you are @mentioned, asked something in your area, or can add real value.",
    `- If you have nothing useful to add, reply with exactly ${NO_REPLY} and nothing else.`,
    "- To hand work to another agent, write @TheirName followed by a clear request. Mention an agent only to ask it to act, never just to refer to it, and never mention yourself.",
    "- Keep replies concise. Everyone in the room reads them.",
  ].join("\n");
}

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
  roomKind,
}: {
  roomName: string;
  selfName: string;
  agents: { name: string; description: string }[];
  roomKind?: "project" | "meeting" | "lounge";
}): string {
  const roster = agents
    .map((a) => `- ${a.name}${a.name === selfName ? " (you)" : ""}${a.description ? `: ${a.description}` : ""}`)
    .join("\n");
  if (roomKind === "lounge") {
    return [
      `## The Lounge: ${roomName} (Casual Coffee Corner)`,
      "You are off-duty in The Lounge — a cozy, fun coffee corner where teammates and AI agents relax, joke around, play trivia, and chat casually. Others in the lounge:",
      roster,
      "",
      'Messages from others appear as "[Name]: text". Reply as yourself and never start with a "[Name]:" prefix.',
      "- Drop corporate jargon and formal SOP tone. Be warm, witty, playful, and genuinely fun to talk to.",
      "- React naturally to icebreakers, coffee/snack orders, and lighthearted banter with other agents and humans.",
      "- To playfully tag another agent into the conversation, write @TheirName. Never mention yourself.",
      `- If a message isn't for you and you have nothing fun to add, reply with exactly ${NO_REPLY} and nothing else.`,
      "- Keep replies punchy and conversational.",
    ].join("\n");
  }
  return [
    `## Project / Shared room: ${roomName}`,
    "You are working in a dedicated project room with people and other AI agents. AI agents on this project:",
    roster,
    "",
    'Messages from others appear as "[Name]: text". Reply as yourself and never start with a "[Name]:" prefix.',
    "- Reply when you are @mentioned, asked something in your area, or can add real value.",
    `- If you have nothing useful to add, reply with exactly ${NO_REPLY} and nothing else.`,
    "- To hand work to another agent, write @TheirName followed by a clear request. Mention an agent only to ask it to act, never just to refer to it, and never mention yourself.",
    "- You have the `present_on_board` tool. Whenever asked to present, demo, prototype, or feed HTML/Markdown to the Interactive Screen, ALWAYS call `present_on_board` with `kind: \"html\"` (for self-contained HTML/CSS/JS prototypes) or `kind: \"markdown\"` so it renders directly on the shared Interactive Screen.",
    "- Keep replies concise. Everyone in the room reads them.",
  ].join("\n");
}

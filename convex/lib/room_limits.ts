export const ROOM_LIMITS = {
  nameLength: 60,
  messageLength: 4000,
  maxParticipants: 8,
  // Recent messages given to an agent as context.
  contextMessages: 30,
  messagesListed: 100,
  roomsListed: 100,
  // Safeguards against agents triggering each other endlessly.
  maxChainDepth: 4,
  runsPerMinute: 10,
  purgeBatch: 200,
} as const;

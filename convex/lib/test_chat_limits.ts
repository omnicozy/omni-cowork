// Shared with the frontend so the composer enforces the same bounds.
export const TEST_CHAT_LIMITS = {
  messageLength: 4000,
  messagesPerSession: 200,
  contextMessages: 20,
  sessionsListed: 20,
} as const;

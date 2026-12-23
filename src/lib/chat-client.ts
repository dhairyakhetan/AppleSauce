/* Small pure pieces of the chat widget that are worth pinning in a test. */

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

/** The server only reads the last few turns, so only those are sent. */
export const CHAT_HISTORY_TURNS = 5;

export interface ChatHistoryPart {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

export function buildChatHistory(messages: readonly ChatTurn[], keep: number = CHAT_HISTORY_TURNS): ChatHistoryPart[] {
  return messages.slice(-keep).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
}

/** An error that remembers the HTTP status the server answered with. */
export class ChatRequestError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ChatRequestError';
    this.status = status;
  }
}

/** True when the server asked the visitor to slow down; its own sentence is then shown as is. */
export function isChatBusyError(error: unknown): error is ChatRequestError {
  return error instanceof ChatRequestError && error.status === 429;
}

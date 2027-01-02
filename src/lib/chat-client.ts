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

export interface QuickAnswer {
  keywords: string[];
  response: string;
}

/** A subject, a paper or a class number means the visitor wants a teacher or a paper, not a fact about the site. */
const ASKS_FOR_A_TEACHER_OR_PAPER =
  /\b(papers?|class(es)?\s*(\d{1,2}|[ivx]+)|math(s|ematics)?|physics|chemistry|biology|science|english|hindi|bengali|sanskrit|history|civics|geography|economics|accounts|accountancy|commerce|business studies|computers?|coding|sociology|psychology)\b/i;

const escapeForRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The ready-made answer for a question about the site, or null when the message should go to the assistant. */
export function findQuickAnswer(message: string, answers: readonly QuickAnswer[]): string | null {
  if (ASKS_FOR_A_TEACHER_OR_PAPER.test(message)) return null;
  // Whole words only: "possible" is not a question about the IB board.
  const says = (keyword: string) => new RegExp(`(^|\\W)${escapeForRegExp(keyword)}(\\W|$)`, 'i').test(message);
  return answers.find((a) => a.keywords.some(says))?.response ?? null;
}

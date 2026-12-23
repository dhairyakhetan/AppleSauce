/**
 * The next question can arrive with two extras in the same answer as the verdict: how sure the computer was
 * (`ai_sure`) and the stored diagrams (`diagrams`). When they are there they are put into the cache under the keys
 * the screen reads, mapped exactly as the two separate reads map their own answers, so those two requests are not
 * sent for that question. When a key is missing (an older database function, a question read the plain way) nothing
 * is seeded and the screen asks for it as before.
 *
 * Question text is never touched here.
 */

import type { QueryClient } from '@tanstack/react-query';
import type { NextQuestionWithContext } from '@/lib/checker-verdict-next';
import { normaliseAiSure, normaliseQuestionDiagrams } from '@/lib/checker-verdict-next';

export const aiSureQueryKey = (scope: string, questionId: string | null | undefined) =>
  ['checker-ai-sure', scope, questionId ?? null] as const;
export const diagramsQueryKey = (scope: string, questionId: string | null | undefined) =>
  ['checker-question-diagrams', scope, questionId ?? null] as const;

/** How long a seeded or read value is trusted (the screen's queries use the same). */
export const SEED_STALE_MS = 10 * 60 * 1000;

/** What was seeded, for the tests. */
export interface SeedResult {
  aiSure: boolean;
  diagrams: boolean;
}

export function seedNextQuestion(
  qc: Pick<QueryClient, 'setQueryData'>,
  scope: string,
  next: Pick<NextQuestionWithContext, 'id' | 'ai_sure' | 'diagrams'>,
): SeedResult {
  const result: SeedResult = { aiSure: false, diagrams: false };
  if (!next.id) return result;
  if (next.ai_sure !== undefined) {
    qc.setQueryData(aiSureQueryKey(scope, next.id), normaliseAiSure(next.ai_sure));
    result.aiSure = true;
  }
  if (Array.isArray(next.diagrams)) {
    qc.setQueryData(diagramsQueryKey(scope, next.id), normaliseQuestionDiagrams(next.diagrams));
    result.diagrams = true;
  }
  return result;
}

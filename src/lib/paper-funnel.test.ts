import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SIGNAL_STRENGTH } from '@/lib/intent/types';

const recordSignal = vi.fn();
vi.mock('@/lib/intent/signals', () => ({ recordSignal: (...a: unknown[]) => recordSignal(...a) }));

import {
  recordGateShown,
  recordGateSignInClicked,
  recordPaperTutorLinkClicked,
} from './paper-funnel';

beforeEach(() => recordSignal.mockClear());

describe('paper funnel signals', () => {
  it('records the gate being shown with the subject only', () => {
    recordGateShown('Maths');
    expect(recordSignal).toHaveBeenCalledWith('paper_gate_shown', { subject: 'Maths' });
  });

  it('records a sign-in press with the subject only', () => {
    recordGateSignInClicked('Physics');
    expect(recordSignal).toHaveBeenCalledWith('paper_gate_signin_clicked', { subject: 'Physics' });
  });

  it('records a tutor link press with the subject and where it sat', () => {
    recordPaperTutorLinkClicked('Maths', 'top');
    expect(recordSignal).toHaveBeenCalledWith('paper_tutor_link_clicked', {
      subject: 'Maths',
      placement: 'top',
    });
  });

  it('carries no other field, so no title, id or path can leave', () => {
    recordGateShown('Maths');
    recordGateSignInClicked('Maths');
    recordPaperTutorLinkClicked('Maths', 'bottom');
    for (const call of recordSignal.mock.calls) {
      expect(Object.keys(call[1] as object).every((k) => k === 'subject' || k === 'placement')).toBe(true);
    }
  });
});

describe('the new kinds cannot move the journey', () => {
  it('are weak signals, so they never reach a slot or the stage', () => {
    expect(SIGNAL_STRENGTH.paper_gate_shown).toBe('weak');
    expect(SIGNAL_STRENGTH.paper_gate_signin_clicked).toBe('weak');
    expect(SIGNAL_STRENGTH.paper_tutor_link_clicked).toBe('weak');
  });
});

import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { PaperTutorLink } from './paper-tutor-link';

function render(to: string, subject: string) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <PaperTutorLink to={to} subject={subject} />
    </MemoryRouter>,
  );
}

describe('PaperTutorLink', () => {
  it('names the subject and points at the page it was given', () => {
    const html = render('/all-tuition-teachers-in-kolkata?filter_subjects=Maths', 'Maths');
    expect(html).toContain('Find a Maths teacher');
    expect(html).not.toMatch(/tutor/i);
    expect(html).toContain('href="/all-tuition-teachers-in-kolkata?filter_subjects=Maths"');
  });

  it('is at least 44px tall and uses no raw hex colour', () => {
    const html = render('/x', 'Maths');
    expect(html).toContain('min-h-11');
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('writes no em or en dash into the copy', () => {
    expect(render('/x', 'Maths')).not.toMatch(/[–—]/);
  });
});

describe('where the tutor links are wired', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

  it('both paper pages show the top link and pass the sign-in sheet a tutor link', () => {
    for (const page of ['../../pages/PaperReader.tsx', '../../pages/BankPaper.tsx']) {
      const src = read(page);
      expect(src).toContain('<PaperTutorLink');
      expect(src).toContain('tutorHref=');
      expect(src).toContain("recordPaperTutorLinkClicked(");
    }
  });

  it('the sign-in sheet records shown and sign-in presses', () => {
    const src = read('../auth/gate-sheet.tsx');
    expect(src).toContain('recordGateShown(');
    expect(src).toContain('recordGateSignInClicked(');
  });
});

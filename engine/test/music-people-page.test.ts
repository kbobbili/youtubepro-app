import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The People page (sharing-phase-2-login.md §7.3) is the owner's: its entries start hidden and only the owner sees
// them; a listener sent to #/people lands on Home. The server refuses /api/admin/* anyway (music-auth.test.ts).

const PAGE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'music', 'dashboard.html'), 'utf8');

describe('People page entries (§7.3)', () => {
  it('the rail and More entries start hidden and follow the owner role', () => {
    expect(PAGE).toMatch(/<button data-place="people" aria-label="People" hidden>/);
    expect(PAGE).toMatch(/<button class="mitem" data-place="people" hidden>/);
    expect(PAGE).toContain("b.hidden = !isOwner();");
  });
  it('the Charts foot shows People beside Health for the owner only', () => {
    expect(PAGE).toMatch(/if \(isOwner\(\)\) html \+= '<div class="chealth">[^\n]*data-place="health"[^\n]*data-place="people"/);
  });
  it('a listener on #/people or #/health goes Home', () => {
    expect(PAGE).toContain("if ((S.place === 'health' || S.place === 'people') && !isOwner()) S.place = 'home';");
  });
  it('the page has no sign-out (§7.4)', () => {
    expect(PAGE).not.toMatch(/sign out|log out/i);
  });
});

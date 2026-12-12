import { describe, expect, it } from 'vitest';
import { coreModule } from './page-files.ts';

// docs/11-music/p2-instant-open.md slice 2, §5: a stored catalog copy is used only when it is this page's (person, role,
// page version), current (the etag /api/state names) and a catalog the page can draw.

type Desc = { person?: unknown; role?: unknown; version?: unknown; etag?: unknown };
type Copy = {
  copyFor: (desc: Desc | null, me: { id: string; role: string } | null, version: string) => boolean;
  copyCurrent: (desc: Desc | null, etag: unknown) => boolean;
  catalogValid: (cat: unknown, etag: string) => boolean;
};
const copy = () => coreModule<Copy>('copy');
const ME = { id: 'p1', role: 'owner' };
const DESC = { person: 'p1', role: 'owner', version: 'v12345678901', etag: 'E1', savedAt: '2026-12-11T10:00:00.000Z' };
const catalog = (o: Record<string, unknown> = {}) => ({
  etag: 'E1', moods: { party: 'Party' },
  languages: [{ language: 'hindi', artists: {}, years: [{ year: 2024, songs: [] }], collections: [{ id: 'c', songs: [] }] }],
  ...o,
});

describe('the stored copy rules (core/copy.js)', () => {
  it('copyFor: only this person, role and page version', async () => {
    const { copyFor } = await copy();
    expect(copyFor(DESC, ME, 'v12345678901')).toBe(true);
    expect(copyFor({ ...DESC, person: 'p2' }, ME, 'v12345678901')).toBe(false); // another person on this browser
    expect(copyFor({ ...DESC, role: 'listener' }, ME, 'v12345678901')).toBe(false); // the role changed
    expect(copyFor(DESC, { id: 'p1', role: 'listener' }, 'v12345678901')).toBe(false); // owner copy, now a listener
    expect(copyFor(DESC, ME, 'vNEW45678901')).toBe(false); // a release
    expect(copyFor(null, ME, 'v12345678901')).toBe(false);
    expect(copyFor(DESC, null, 'v12345678901')).toBe(false);
    expect(copyFor({ role: 'owner', version: 'v12345678901' }, ME, 'v12345678901')).toBe(false); // missing person
  });

  it('copyCurrent: the etag /api/state names, nothing else', async () => {
    const { copyCurrent } = await copy();
    expect(copyCurrent(DESC, 'E1')).toBe(true);
    expect(copyCurrent(DESC, 'E2')).toBe(false);
    expect(copyCurrent({ ...DESC, etag: undefined }, undefined)).toBe(false);
    expect(copyCurrent({ ...DESC, etag: '' }, '')).toBe(false);
    expect(copyCurrent(null, 'E1')).toBe(false);
  });

  it('catalogValid: what derive() walks, with the same etag; valid JSON that is not a catalog fails', async () => {
    const { catalogValid } = await copy();
    expect(catalogValid(catalog(), 'E1')).toBe(true);
    for (const [name, bad] of [
      ['{}', {}], ['null', null], ['a string', 'x'], ['another etag', catalog({ etag: 'E2' })], ['no moods', catalog({ moods: undefined })],
      ['no languages', catalog({ languages: undefined })], ['empty languages', catalog({ languages: [] })],
      ['a language without years', catalog({ languages: [{ language: 'hindi', artists: {}, collections: [] }] })],
      ['a year without songs', catalog({ languages: [{ language: 'hindi', artists: {}, years: [{ year: 2024 }], collections: [] }] })],
      ['no collections', catalog({ languages: [{ language: 'hindi', artists: {}, years: [] }] })],
      ['no artists', catalog({ languages: [{ language: 'hindi', years: [], collections: [] }] })],
    ] as const) expect(catalogValid(bad, 'E1'), name).toBe(false);
  });
});

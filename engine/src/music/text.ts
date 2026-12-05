/** Text normalization shared by music matching (ported from the prototype, docs/11-music/plan.md §7). */

/** Lowercase ASCII words: accents stripped, soundtrack suffixes removed, punctuation collapsed to single spaces. */
export const norm = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(?original motion picture soundtrack\)?/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Decode the HTML entities JioSaavn leaves in titles. */
export const decodeEntities = (s: string): string =>
  s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

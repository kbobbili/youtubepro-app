import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';
import { loadCollections, repoRoot } from '../src/config.ts';
import { loadMusicConfig, musicChannels, parseMusicConfig, songsForYear } from '../src/music/config.ts';

const raw = () => parseYaml(fs.readFileSync(path.join(repoRoot(), 'config', 'music.yaml'), 'utf8'));

describe('music config', () => {
  it('the checked-in config is valid and stays clear of sports collections', () => {
    const cfg = loadMusicConfig();
    const sports = new Set(loadCollections().collections.map((c) => c.id));
    expect(cfg.collections.every((c) => c.id.startsWith('music-') && !sports.has(c.id))).toBe(true);
    expect(cfg.moods.feel_good).toBe('soulful'); // ADR-022
    expect(cfg.budget.sportsReserve).toBe(3000);
    expect(musicChannels(cfg, 'hindi').map((c) => c.name)).toContain('T-Series');
  });

  it('English is a dashboard preview language only: never a configured language or a weekly one', () => {
    const cfg = loadMusicConfig();
    expect(cfg.dashboard.previewLanguages).toEqual(['english']);
    expect(cfg.languages).not.toHaveProperty('english');
    expect(cfg.weekly.languages).not.toContain('english');
    const r = raw();
    r.dashboard.previewLanguages = ['hindi'];
    expect(() => parseMusicConfig(r, [])).toThrow(/hindi is already a configured language/);
    const r2 = raw();
    delete r2.dashboard;
    expect(parseMusicConfig(r2, []).dashboard.previewLanguages).toEqual([]);
  });

  it('rejects collection ids that could reach a sports playlist', () => {
    const r = raw();
    r.collections.push({ id: 'bills', language: 'hindi', kind: 'this_year', title: 'x' });
    expect(() => parseMusicConfig(r, ['bills'])).toThrow(/must start with "music-"[\s\S]*collides with a sports collection id/);
    const r2 = raw();
    r2.collections.push({ id: 'music-hindi-party', language: 'hindi', kind: 'mood', mood: 'party', title: 'dup' });
    expect(() => parseMusicConfig(r2, [])).toThrow(/duplicate id/);
    const r3 = raw();
    r3.collections[0].id = 'music-x';
    expect(() => parseMusicConfig(r3, ['music-x'])).toThrow(/collides/);
  });

  it('rejects unknown languages and moods, non-channel IDs, and a channel in two languages', () => {
    const r = raw();
    r.collections.push({ id: 'music-tamil-party', language: 'tamil', kind: 'mood', mood: 'party', title: 'x' });
    r.collections.push({ id: 'music-hindi-feel-good', language: 'hindi', kind: 'mood', mood: 'feel_good', title: 'x' });
    r.languages.telugu.channels.push({ ...r.languages.hindi.channels[0] });
    const message = (() => {
      try {
        parseMusicConfig(r, []);
        return '';
      } catch (err) {
        return (err as Error).message;
      }
    })();
    expect(message).toMatch(/unknown language tamil/);
    expect(message).toMatch(/mood feel_good is not a published mood/);
    expect(message).toMatch(/listed under both hindi and telugu/);
    const r2 = raw();
    r2.languages.hindi.channels[0].id = '@tseries';
    expect(() => parseMusicConfig(r2, [])).toThrow();
  });

  it('songs per year follow the era table', () => {
    const r = raw();
    r.ranking.songsPerYear = [{ from: 2005, songs: 60 }, { from: 2010, songs: 100 }];
    const cfg = parseMusicConfig(r, []);
    expect([2005, 2009, 2010, 2025].map((y) => songsForYear(cfg, y))).toEqual([60, 60, 100, 100]);
    expect(() => musicChannels(cfg, 'tamil')).toThrow(/Unknown language/);
  });
});

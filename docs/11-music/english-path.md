# Music: adding English — genres, moods and the catalog anchor (discussion)

Status: **discussion, 2026-12-07** (raised by the user ahead of adding English). Nothing decided; no build planned.
The open questions are in §6.

## 1. The question

English music has well-defined genres (rock, pop, rap and so on), while the app is organised around moods. How
should genres fit in once English is added?

**Short answer:** genre is the smaller question. The bigger one is that the whole music pipeline is built around
**films**, and English pop isn't film music. Once that is solved, genre fits in as a second dimension next to mood,
not a replacement for it.

## 2. Why English is different from Telugu

Telugu was "Hindi with different channels". English breaks the core model at four points:

| Pipeline step | Hindi / Telugu today | English |
| --- | --- | --- |
| What defines the catalog | TMDB films per year (ADR-019) | No films. The unit is the **artist and album/single** |
| Track lists | JioSaavn / Wikipedia film albums | Albums from an artist catalog source |
| Trusted channels | A handful of film labels (T-Series, Sony…), trusted by ID | Thousands of artist channels and VEVO channels; the trusted list grows much faster |
| Language rule | "Films first made in the language" (ADR-025) | Needs a new rule, for example "songs by English-language artists" |

**What carries over unchanged:** YouTube views as the ranking signal, Claude matching titles and deciding mood,
years, the weekly run, the dashboard, listener data and History.

So English needs a **different anchor**, artists instead of films, before any UI question. Candidate sources to test:

- **MusicBrainz:** open data, with releases and community genre tags.
- **Last.fm:** official API, with top tracks and tags.

Per `CLAUDE.md`, these are hypotheses to test, not choices.

## 3. Mood and genre are different axes

They answer different questions:

- **Mood:** how a song feels, which is what you want right now (Party, Romantic, Soulful).
- **Genre:** what kind of music it is, which is mostly a property of the **artist**.

Film music is mostly one genre ("filmi"), so mood was the only useful axis. In English, genre is the main way people
browse and mood is the secondary one. Both apply to English songs: a rock song can be Party or Soulful.

### Recommendation

Keep **mood universal**, and add **genre as an optional dimension that a language turns on in config**.

- **Why keep mood everywhere:** the Daily Mix, the Moods row, Eras, mood corrections and the published playlists are
  all built on it. Dropping mood for English would fork the whole app.
- **Where genre lives:** on the artist by default, with a per-song override for the exceptions. Claude decides it from
  source tags, the same way it decides mood today. One main genre per song, like one mood per song, keeps the chips and
  tiles simple.
- **A small fixed list:** about 6 to 8 genres, for example Pop, Rock, Hip-hop/Rap, R&B, Electronic/Dance,
  Indie/Alternative, maybe Country or Latin. A fixed list keeps the browse tiles stable, unlike free-form tags.
- **Hindi and Telugu don't change.** Genre UI appears only where a language has genres turned on.

## 4. What it could look like in the app

```text
Language: Hindi | Telugu | English
                              │
           ┌──────────────────┴──────────────────┐
     Mood (everywhere)                 Genre (English only)
  Daily Mix, Moods, Eras,         Home "Genres" row, Mixer genre
  mood chips, playlists           tiles, a Genre chip on song lists
```

- **Mixer:** genre tiles above the mood tiles for English, so you could pick "Rock × Soulful × 2010s".
- **Artists and Albums** become more central for English, since that's how English music is organised. Both pages
  already exist.
- **History, Favorites and Recent** work as they are, plus a genre chip.

## 5. Things to decide first

- ⚠ **This is a scope change.** ADR-018 and `CLAUDE.md` describe music as Hindi and Telugu film music. English needs a
  new decision record, plus a rule that replaces ADR-025 for English.
- ⚠ **YouTube quota:** a third catalog shares the music budget that sits behind the sports reserve. A one-year
  prototype will show the cost.

**Suggested first step:** do what worked for Hindi, a **one-year English prototype (say 2015)**. It would test:

1. whether an artist-based source gives a good top 100;
2. whether official channels can be trusted at that scale;
3. whether Claude's genre and mood calls look right.

That should come before designing any genre screens.

## 6. Open questions for the owner

1. **What should English be:** the big hits of each year since 2005 (like Hindi), or built around the artists and
   genres you actually listen to?
2. **Which genres matter to you?** If it's really two or three, genre might only need to be a chip, not its own browse
   row.
3. **Does English belong in the same weekly run and playlists,** or only in the dashboard at first?

The answers decide whether the next step is a prototype plan or a genre design board.

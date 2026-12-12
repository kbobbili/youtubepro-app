# P4b slice 4: phone sizes become role tokens

**Status:** built 2026-12-12 (commits 4a–4d; what each diff showed is in the main plan's §13). Plan revised after
two agent reviews the same day. Slice 4 of `p4b-tokens-sizes.md` (§9).
Start from that file's §13: it says what slices 0–3 built and gives the sign-in and capture commands. **Nothing
changes on screen.**

## 1. What the slice does

```text
tokens.css   --chip-h: 40px  (laptop designed value, on :root)
   │
sizes.css    body.phone { --chip-h: max(32px, calc(44px - (44px - 32px) * var(--ph-k))); }
   │
pages.css    .chip { min-height: var(--chip-h); }       ← one rule, both screens
phone.css    body.phone .chip { position: relative; }   ← the size declaration is gone
```

- **Shared sizes** (§3, group A): the base rule reads a role token whose value in `tokens.css` is the laptop size.
  PHONE SIZES sets the token with today's formula and floor. The `body.phone` declaration that only swapped the
  size is deleted, and so is the whole rule if nothing else is left in it.
- **Split sizes** (group B): one `--ph-*` drives laptop rules with different designed sizes. It becomes several
  role tokens, each with its own laptop value, all set from the same phone line (§2 of the main plan).
- **Phone-only sizes** (group C): no laptop rule draws them. They **keep their `--ph-*` name** and their phone rule,
  untouched (owner, 2026-12-12). `--ph-*` then means "phone only".
- **Stays as it is:** the knob `--ph-k`, every "today → compact" formula, every floor, the rule order, the web and
  TV zooms. Role tokens stay at their designed values. Nothing scales them, so zoomed content is never scaled
  twice (main plan §12).

**16 of the 38 phone sizes are shared** (12 in A, 4 in B); 22 stay phone-only. Most `body.phone` rules also change
layout (grid areas, padding, radius) and stay. Some laptop sizes live where a token can't reach yet: grid templates,
or rules that width media queries override.

## 2. Four traps (checked per token before deleting a phone declaration)

1. **Width media queries.** A 390 px phone matches `max-width: 1000px` and `720px`. Today the `body.phone` rule
   wins because it is more specific. Delete it, and the media rule's literal applies instead. Example:
   `.htile .tl { font-size: 24px }` at ≤1000 px. **If a media query sets the same property for that element, keep
   the phone declaration** (it reads the role token).
2. **Different scope or property.** The phone rule targets a narrower selector (`:is(.actrow, #sticky) .btn` vs
   `.btn`) or sets a property the base rule doesn't set (`.htile` width/height). Keep the phone declaration.
3. **Phone rules that outrank a variant.** A phone rule that stays can beat a more specific base variant:
   `body.phone .htile .tl` outranks `.htile.era .tl` and `.htile.alb .tl`. Each variant needs its own phone rule.
   Album tiles have one (16 px). The Era one stays and reads `--era-title` (§3 B).
4. **Shorthands.** A token inside `font:` keeps the rest of the shorthand (`font: 700 var(--home-h2)/1.1 var(--head)`).
   If the phone shorthand also changes the weight or font family (Recent card text), the phone rule stays.

The before/after diff catches all four. These checks are here so a non-empty diff is quick to explain.

## 3. Starting map

Read from the code on 2026-12-12. **The diff decides.** If a token can't reach an empty diff, move it to group C
and note it in §13 of the main plan.

**Rename rule:** once a commit renames a `--ph-*`, no `var(--ph-<old name>)` may be left anywhere. Several phone
rules stay but switch to the new name. A missed one becomes an invalid value, which the diff would catch, but it is
quicker to find them up front:
- `.hband` gap: `var(--home-gap)`
- `.htile .tl` font-size (trap 1) and `.htile.era .tl` (trap 3)
- `.tband` heading svg: `calc(var(--band-title) - 2px)`
- `.tband .avatar` font: `calc(var(--avatar) * .36)`
- `.nrow` padding: `calc((44px - var(--chip-h)) / 2)`

Search check after each commit: `grep -rn "var(--ph-<old>)" engine/src/web` must return nothing.

**A: shared** (role token in `tokens.css`; the base rule reads it; the phone size declaration is deleted)

| `--ph-*` | Role token (laptop value) | Base rule | Note |
|---|---|---|---|
| `--ph-home-gap` | `--home-gap` (40) | `.home` gap | **`body.phone .hband` stays** and its gap reads `--home-gap`. It looks like a copy of the ≤1000 px media rule, but the phone class also covers touch screens up to 500 px tall at any width (`layout.js`, `PHONE_MQ`): a 1100×450 touch screen is a phone that doesn't match the media rule, and no capture viewport would show it |
| `--ph-tile-c` | `--tile-count` (15) | `.htile .tc` | |
| `--ph-artist` | `--artist-circle` (128) | `.hart`, `.hart .c` (font `calc(* .3125)` = 40), `.hart .n` max-width | |
| `--ph-peek` | `--peek-w` (210) | `.peek`, `.peek svg` (height `* 2/3` = 140) | phone keeps its svg offsets |
| `--ph-bub-r` | `--bub-r` (110px) | `artists.js` reads it | **rename the script reader in the same commit.** The phone already draws 110 (§8), so **its phone line goes** and the `tokens.css` value is enough. With a plain `110px` the reader no longer needs its `\|\| 110` fallback |
| `--ph-bub-gap` | `--bub-gap` (.35) | `artists.js` reads it | the same on both screens: **its phone line goes**, the `tokens.css` value is enough. Its `\|\| 0.35` fallback goes too: `tokens.css` always defines it as a plain number |
| `--ph-row-t` | `--row-title` (16) | `.row .play` | |
| `--ph-row-s` | `--row-sub` (14) | `.row .sub, .row .cr`, `.row .vw` | |
| `--ph-chip`, `--ph-chip-t` | `--chip-h` (40), `--chip-text` (15) | `.chip` | the phone rule keeps `position: relative` |
| `--ph-avatar` | `--avatar` (72) | `.tband .avatar` width/height | font stays separate (laptop 24 ≠ 72 × .36) |
| `--ph-menu-row` | `--menu-row` (40) | `#menu button` min-height | the phone rule is deleted |

**B: split** (one phone line sets several role tokens)

| `--ph-*` | Role tokens (laptop values) | Note |
|---|---|---|
| `--ph-h2` | `--home-h2` (28, `.hsh h2`), `--box-h2` (30, `.schead > h2`) | the main plan's example. **Both in the same commit** (4b): `--ph-h2` goes away with them |
| `--ph-band` | `--band-title` (30), `--band-title-id` (34, `.tband.ident`) | the phone svg size stays phone-only and reads `--band-title` |
| `--ph-tile-t` | `--tile-title` (30), `--era-title` (34) | **trap 1:** a ≤1000 px media query sets `.htile .tl` to 24, so `body.phone .htile .tl` stays and reads `--tile-title`. **Trap 3:** `body.phone .htile.era .tl` stays and reads `--era-title`; the phone block sets `--era-title: calc(var(--tile-title) + 5px)` |
| `--ph-recent` | `--recent-h` (112, `.rgrid` rows), `--recent-th` (86, `.rcard .rth`) | the `.rgrid` phone rule keeps `gap: 8px` |

**C: phone-only, keep `--ph-*` and their phone rules unchanged:**
- **No laptop rule draws them:** `--ph-bar`, `--ph-tabs`, `--ph-tab-icon` (the phone's top bar and tabs),
  `--ph-sheet-row` (the More sheet opens only from the phone tabs), `--ph-p-title`, `--ph-p-sub` (`#pInfo` is hidden
  on every non-phone screen), `--ph-p-btn`, `--ph-p-play`, `--ph-p-icon`, `--ph-upnext`, `--ph-mini`, `--ph-mini-th`
  (the phone's own mini bar layout).
- **The laptop size can't take a token yet:** `--ph-tile` (laptop tiles get their width from the grid, `--n`; the
  phone sets a width and height the base rule doesn't set, trap 2), `--ph-th` (the laptop width lives in about 25
  grid templates; P4c), `--ph-th-hist` (media-query widths), `--ph-row-py`, `--ph-box-py` (phone rules that also
  change the other padding sides), `--ph-band-th` (scope: `.tband .athumb` vs `.athumb`), `--ph-btn`, `--ph-btn-t`
  (scope, trap 2), `--ph-recent-t` (trap 4).
- **Already behind a role token:** `--ph-pad` feeds `--pad`; it is also read directly where `--pad` is overridden
  locally.

## 4. Where things go

- **`tokens.css`:** a new `:root` block, "Role sizes (p4b-tokens-sizes.md §2)", grouped like PHONE SIZES (Home,
  Rows, Box header, Menus). One comment line per token naming its role.
- **`sizes.css` PHONE SIZES:** each group A/B line renames its property to the role token. The formula, the floor
  and the "today → compact" comment stay. A split line becomes one line per role token. Keep each token's own
  "today" value: phone today is not the laptop value (Home headings: phone 22, laptop 28). The `--ph-bub-r` and
  `--ph-bub-gap` lines go.
  Group C lines are unchanged. Update the block's header comment: "sets role tokens (tokens.css) and the phone-only
  `--ph-*`".
- **Base rules** in `shell.css`, `pages.css`, `home-people.css`, `player.css` (`#menu`): the literal becomes
  `var(--role)`.
- **`engine/test/music-css-tokens.test.ts`:** each commit lowers the `px` counts it removes (the test fails on a
  count that is too low as well as too high, and its message says so).
- **`artists.js`:** `--ph-bub-r` / `--ph-bub-gap` → `--bub-r` / `--bub-gap`, in the same commit as the `sizes.css`
  rename. Both fallbacks go, because both tokens are now plain values in `tokens.css`.

## 5. Commits: one per group, each with its own empty diff

Smaller diffs are quicker to explain when one isn't empty. Each commit removes its `--ph-*` names completely
(rename rule, §3):

| # | Group | Tokens |
|---|---|---|
| 4a | Menus | `--menu-row` |
| 4b | Home, and both headings | `--home-gap`, `--home-h2`, `--box-h2`, `--tile-title`, `--era-title`, `--tile-count`, `--recent-h`, `--recent-th`, `--artist-circle`, `--peek-w`, `--bub-r`, `--bub-gap` (+ `artists.js`) |
| 4c | Rows | `--row-title`, `--row-sub` |
| 4d | Box header | `--band-title`, `--band-title-id`, `--avatar`, `--chip-h`, `--chip-text` |

Each commit message says what its diff showed (as in slice 3).

## 6. Proof, per commit

Same method as the main plan's §7.1. The commands are in its §13.

1. **Once, at the start, on the clean tree:**
   - Playwright in the scratch folder, and a session file from one `--invite` run.
   - Two captures, `before-1` and `before-2`, that must compare equal.
   - **The knob baseline:** set `--ph-k: 0` in `sizes.css`, capture into `knob0-before` (the phone portrait is
     enough), then **put the knob back to 1** and check that `git status` is clean again.
2. **Each commit:** edit → capture `after` → `--compare=before,after` must be empty at all five web and phone
   viewports, states and pseudo-elements included. Then run the search check (§3) and `pnpm test` for the token
   check (known unrelated failures: main plan §13). Commit.
3. **The next commit's "before"** is the previous commit's `after`. It is the same tree, captured minutes earlier,
   and its empty diff already showed the capture is steady. No fresh double capture is needed between groups.
4. **The knob check, after 4d:** set `--ph-k: 0` again, capture `knob0-after`, compare with `knob0-before`. It must
   be empty. This shows the formulas moved with their tokens at a second knob value, not only at 1. Put the knob
   back.
5. A `?screen=tv` capture is not compared (no baseline). Tokens are at designed values, so the TV draws as before.

## 7. Done when

- Groups A and B read role tokens on both screens; group C is unchanged; no `var(--ph-*)` of a renamed size is left;
  any token moved from A/B to C is listed in the main plan's §13 with its reason.
- Every commit's diff was empty at the five viewports; the knob check was empty.
- The token check passes with lowered counts; `artists.js` reads `--bub-r` / `--bub-gap`.
- The main plan's §13 has a "Slice 4" entry: tokens added, phone rules deleted, counts after.
- **Stop and ask the owner** if a token can't reach an empty diff without a visible change, or if the code
  contradicts this map in a way that changes scope.

## 8. Found while planning

- **The phone's bubble-size formula never had an effect; decided: the cap is 110 on every screen (2026-12-12).**
  `artists.js` reads the radius cap with `parseFloat`, which gets `NaN` from the phone's `calc(...)` value, so the
  phone has always drawn the 110 fallback, not the 96 the "110 → 96" line intended. Making 96 work would mean extra
  code to resolve the value and a visible change, for bubbles no one has found too big. So the dead phone line goes
  (§3 A), and `--bub-r: 110px` in `tokens.css` holds what every screen already draws. If smaller phone bubbles are
  wanted later, a plain value in PHONE SIZES (`--bub-r: 96px;`) does it, since `parseFloat` reads plain values.
- **Phone class vs width media queries:** the phone class covers screens under 600 px wide and touch screens up to
  500 px tall at any width. Width media queries (≤1000, ≤720) don't cover that second case, and none of the five
  capture viewports is wider than 1000 px with the phone class. So a phone rule that looks like it repeats a media
  rule may still be needed. Keep such rules unless a capture at, say, 1100×450 with touch shows otherwise.

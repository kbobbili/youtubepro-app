# Personal apps · logos & icons

Saved copy of the design canvas for the personal app family (Muzic · Sportz · Finanz),
taken 2026-12-08 from the claude.ai artifact
https://claude.ai/artifact/GoCassJNeHSucES7z5eJpg (private to the owner).

Reusable for future apps in the family: icon directions, round badge, wordmarks, the
tilted-z treatment, and how the name sits in phone and web headers.

## Boards

| File | Board |
| --- | --- |
| `Main.dc.html` | A · Screen (from today's icon) |
| `OptionB.dc.html` | B · The letter |
| `OptionC.dc.html` | C · Glyph |
| `InContext.dc.html` | In use: phone header and home screen |
| `PhoneHeaders.dc.html` | Phone header: name size ideas |
| `WebRail.dc.html` | Web: name size ideas |
| `Badges.dc.html` | Round badge: six directions × three apps |
| `Wordmarks.dc.html` | Wordmarks: coloured z and z fonts |
| `TiltZ.dc.html` | Tilted z: 0° to 18° anticlockwise |
| `Icon.dc.html`, `Badge.dc.html`, `Switch.dc.html`, `PageStub.dc.html` | Shared components the boards import |

`canvas.json` holds the canvas layout: board positions, sizes, section titles and order.

## Notes

- These are canvas source files, not standalone pages. They use the canvas runtime
  (`support.js`, `<dc-import>`, `<sc-for>`), which is not saved here, so opening them
  directly in a browser will not render them. Read them for the SVG, colours, fonts
  (Space Grotesk, Figtree) and layout, or re-import them into a new canvas.
- The chosen direction for Muzic (round gradient badge + gradient z) is recorded in
  `docs/07-decisions.md` and `docs/11-music/`.

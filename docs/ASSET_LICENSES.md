# Asset and dependency licences

## Game assets (all original, created for this project)

| Asset | Source | Licence |
| --- | --- | --- |
| 8 characters (geometry, rig, animation) | Procedurally generated in `apps/web/src/game3d/character.ts` | Project-owned |
| Character portraits | Generated SVG, `apps/web/src/ui/Portrait.tsx` | Project-owned |
| 4 venues, stadium, crowd, boards, sky | Procedural, `apps/web/src/game3d/environment.ts` | Project-owned |
| Logo / ball mark | Hand-written SVG, `apps/web/src/ui/Logo.tsx`, `public/favicon.svg` | Project-owned |
| Sound effects, crowd, menu music | Synthesised at runtime with WebAudio, `apps/web/src/audio/engine.ts` | Project-owned |
| Umpire voice | The browser's built-in `speechSynthesis` voices at runtime (nothing shipped) | Provided by the device OS |

No third-party models, textures, audio files, motion capture or voice recordings are included. No real players,
tournaments, sponsors or existing game characters are depicted. Venue and character names are fictional.

## Fonts (bundled)

| Font | Package | Licence |
| --- | --- | --- |
| Barlow Condensed | `@fontsource/barlow-condensed` 5.3 | SIL Open Font License 1.1 |
| Inter (variable) | `@fontsource-variable/inter` 5.3 | SIL Open Font License 1.1 |

## Main runtime dependencies

| Package | Version | Licence |
| --- | --- | --- |
| three | 0.187 | MIT |
| react, react-dom | 19.3 | MIT |
| socket.io, socket.io-client | 4.8 | MIT |
| fastify, @fastify/static | 5.12 / 11.0 | MIT |
| drizzle-orm | 0.45 | Apache-2.0 |
| postgres | 4.3 | Unlicense |
| qrcode | 1.5 | MIT |
| tailwindcss | 4.3 | MIT |

Build-time: vite (MIT), lightningcss (MPL-2.0, build tool only, not shipped), esbuild (MIT), TypeScript
(Apache-2.0), Vitest (MIT), Playwright (Apache-2.0), ESLint (MIT).

## Adding assets later

Record every new asset here with its source URL, author, licence and proof of purchase/permission before it is
committed. Commercial assets, motion capture and AI voice generation require the owner's explicit approval
before purchase.

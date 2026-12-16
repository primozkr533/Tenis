# Characters and assets

## What exists now

Eight **original, fictional** characters (four male, four female), all with identical gameplay attributes:

| Id | Name | Fictional home | Presentation | Look | Flair |
| --- | --- | --- | --- | --- | --- |
| marco | Marco Vale | Portoluce | male | swept hair, athletic build | showman |
| kenji | Kenji Aoba | Shirahama | male | crop hair, lean build | focused |
| theo | Theo Okafor | Lagos Bay | male | buzz hair, strong build | fiery |
| luka | Luka Brenner | Alpstadt | male | curls hair, athletic build | calm |
| nina | Nina Sol | Valmora | female | ponytail hair, athletic build | fiery |
| amara | Amara Diallo | Saint-Coral | female | braids hair, strong build | showman |
| freya | Freya Lind | Nordhavn | female | bun hair, lean build | calm |
| isabela | Isabela Cruz | Puerto Alto | female | bob hair, athletic build | focused |

Heights differ cosmetically (1.69–1.91 m); reach, speed and contact geometry are identical.

They are built **procedurally in code** (`apps/web/src/game3d/character.ts`): a jointed skeleton (hips, spine,
chest, neck, head, shoulders, elbows, wrists, hips, knees, ankles), body proportions from build/height, skin,
hair style geometry, outfits (shirt with accent stripes, shorts or skirt, shoes with coloured soles, optional
headband), and a racket. Left-handed players are mirrored.

Animation: keyframed pose tracks (forehand, backhand, serve, smash, forehand/backhand volley, celebrate,
disappointed, victory, defeat), locomotion blending (idle sway, run cycle scaled by effort, side-steps),
split-step on the opponent's contact, racket preparation from the planned contact, and **two-bone IK** that
places the racket hand at the actual contact point.

Phone portraits (`apps/web/src/ui/Portrait.tsx`) are flat SVGs generated from the same definitions.

## Honest assessment

These are clean, readable stylised low-poly characters, good enough for a playable product test. They are **not**
the "commercial-quality, cohesive, professionally animated" 3D art the final product should have: no skinned
meshes, no textures, no facial animation, no motion-captured strokes.

## Recommended production path (needs your approval before any purchase)

1. Commission or create 8 rigged characters (glTF 2.0, ~8–15k triangles each, shared humanoid skeleton,
   1–2 texture sets, LOD1/LOD2) in the same art style.
2. Animation set on the shared skeleton: idle, ready, split step, run/strafe/backpedal blend space, forehand and
   backhand (flat/topspin/slice), volleys, serve, smash, lob, celebrations/disappointment per flair.
3. Replace `CharacterRig` internals with a glTF loader + `AnimationMixer`, keeping its public interface
   (`update(snapshot, time, dt, {contactPoint})`, `setHand`, `splitStep`) and the IK pass.
4. Record each asset's source and licence in [ASSET_LICENSES.md](ASSET_LICENSES.md).

Never use likenesses of real players, real tournament branding or copyrighted game characters.

/** Original, fictional characters and venues. None of these represent real people, tournaments or brands. */

export type HairStyle = 'crop' | 'buzz' | 'curls' | 'swept' | 'ponytail' | 'bun' | 'bob' | 'braids';
export type BodyBuild = 'lean' | 'athletic' | 'strong';

export interface CharacterDef {
  id: string;
  name: string;
  nation: string; // fictional club / home city label
  presentation: 'male' | 'female';
  build: BodyBuild;
  /** Purely cosmetic height in metres. Gameplay reach is identical for all characters (balanced play). */
  height: number;
  skin: string;
  hair: { style: HairStyle; color: string };
  outfit: { top: string; topAccent: string; bottom: string; bottomStyle: 'shorts' | 'skirt'; shoes: string; sole: string; band?: string };
  racket: { frame: string; accent: string; strings: string };
  /** Animation personality: drives idle sway, celebration and disappointment styles. */
  flair: 'calm' | 'fiery' | 'showman' | 'focused';
  tagline: string;
}

export const CHARACTERS: readonly CharacterDef[] = [
  {
    id: 'marco', name: 'Marco Vale', nation: 'Portoluce', presentation: 'male', build: 'athletic', height: 1.86,
    skin: '#c99a76', hair: { style: 'swept', color: '#2b1d14' },
    outfit: { top: '#f4f6fb', topAccent: '#1d3fbf', bottom: '#14204a', bottomStyle: 'shorts', shoes: '#ffffff', sole: '#1d3fbf' },
    racket: { frame: '#14204a', accent: '#c6ff3d', strings: '#f2f2f2' }, flair: 'showman', tagline: 'Big serve, bigger grin.',
  },
  {
    id: 'kenji', name: 'Kenji Aoba', nation: 'Shirahama', presentation: 'male', build: 'lean', height: 1.78,
    skin: '#e3bf99', hair: { style: 'crop', color: '#121212' },
    outfit: { top: '#101a3a', topAccent: '#c6ff3d', bottom: '#101a3a', bottomStyle: 'shorts', shoes: '#d8dde8', sole: '#c6ff3d', band: '#c6ff3d' },
    racket: { frame: '#e8e8e8', accent: '#ff4f5e', strings: '#ffe15c' }, flair: 'focused', tagline: 'Every ball comes back.',
  },
  {
    id: 'theo', name: 'Theo Okafor', nation: 'Lagos Bay', presentation: 'male', build: 'strong', height: 1.91,
    skin: '#6b4430', hair: { style: 'buzz', color: '#0d0b0a' },
    outfit: { top: '#ff6a2b', topAccent: '#ffffff', bottom: '#1a1a1f', bottomStyle: 'shorts', shoes: '#1a1a1f', sole: '#ff6a2b' },
    racket: { frame: '#1a1a1f', accent: '#ff6a2b', strings: '#ffffff' }, flair: 'fiery', tagline: 'Hits through the court.',
  },
  {
    id: 'luka', name: 'Luka Brenner', nation: 'Alpstadt', presentation: 'male', build: 'athletic', height: 1.83,
    skin: '#efcfb4', hair: { style: 'curls', color: '#b5803f' },
    outfit: { top: '#2f8f5b', topAccent: '#f4f1e6', bottom: '#f4f1e6', bottomStyle: 'shorts', shoes: '#f4f1e6', sole: '#2f8f5b', band: '#f4f1e6' },
    racket: { frame: '#2f8f5b', accent: '#f4f1e6', strings: '#e7e7e7' }, flair: 'calm', tagline: 'Patient. Precise. Polite.',
  },
  {
    id: 'nina', name: 'Nina Sol', nation: 'Valmora', presentation: 'female', build: 'athletic', height: 1.77,
    skin: '#d6a77f', hair: { style: 'ponytail', color: '#3a2416' },
    outfit: { top: '#c6ff3d', topAccent: '#0b1433', bottom: '#0b1433', bottomStyle: 'skirt', shoes: '#ffffff', sole: '#c6ff3d', band: '#0b1433' },
    racket: { frame: '#0b1433', accent: '#c6ff3d', strings: '#ffffff' }, flair: 'fiery', tagline: 'First strike, every time.',
  },
  {
    id: 'amara', name: 'Amara Diallo', nation: 'Saint-Coral', presentation: 'female', build: 'strong', height: 1.81,
    skin: '#5a3a29', hair: { style: 'braids', color: '#141010' },
    outfit: { top: '#7a3cff', topAccent: '#ffffff', bottom: '#ffffff', bottomStyle: 'skirt', shoes: '#ffffff', sole: '#7a3cff' },
    racket: { frame: '#ffffff', accent: '#7a3cff', strings: '#efefef' }, flair: 'showman', tagline: 'Owns the big moments.',
  },
  {
    id: 'freya', name: 'Freya Lind', nation: 'Nordhavn', presentation: 'female', build: 'lean', height: 1.74,
    skin: '#f3d6c2', hair: { style: 'bun', color: '#e2c27a' },
    outfit: { top: '#ffffff', topAccent: '#2bb5d9', bottom: '#2bb5d9', bottomStyle: 'skirt', shoes: '#ffffff', sole: '#2bb5d9', band: '#2bb5d9' },
    racket: { frame: '#2bb5d9', accent: '#ffffff', strings: '#f6f6f6' }, flair: 'calm', tagline: 'Angles from everywhere.',
  },
  {
    id: 'isabela', name: 'Isabela Cruz', nation: 'Puerto Alto', presentation: 'female', build: 'athletic', height: 1.69,
    skin: '#b98262', hair: { style: 'bob', color: '#1c0f0a' },
    outfit: { top: '#ff3d7f', topAccent: '#ffd23d', bottom: '#20224a', bottomStyle: 'shorts', shoes: '#20224a', sole: '#ffd23d', band: '#ffd23d' },
    racket: { frame: '#ff3d7f', accent: '#20224a', strings: '#ffffff' }, flair: 'focused', tagline: 'Runs down everything.',
  },
] as const;

export type CourtId = 'hard' | 'clay' | 'grass' | 'night';

export interface SurfacePhysics {
  /** Vertical coefficient of restitution of the ball on this surface. */
  restitution: number;
  /** Coulomb friction coefficient between ball and surface during the bounce. */
  friction: number;
  /** Player movement multiplier (clay is a little slower to accelerate on). */
  footing: number;
}

export interface CourtDef {
  id: CourtId;
  name: string;
  location: string;
  surfaceLabel: string;
  physics: SurfacePhysics;
  palette: { surface: string; surround: string; lines: string; accent: string; sky: string; skyHorizon: string };
  time: 'day' | 'golden' | 'night';
}

export const COURTS: readonly CourtDef[] = [
  {
    id: 'hard', name: 'Meridian Arena', location: 'Harbour City', surfaceLabel: 'Hard',
    physics: { restitution: 0.76, friction: 0.55, footing: 1 },
    palette: { surface: '#2a5bd7', surround: '#1b3a8f', lines: '#ffffff', accent: '#c6ff3d', sky: '#4f8fe0', skyHorizon: '#cfe3f7' }, time: 'day',
  },
  {
    id: 'clay', name: 'Terra Rossa Club', location: 'Costa Lumina', surfaceLabel: 'Clay',
    physics: { restitution: 0.81, friction: 0.8, footing: 0.93 },
    palette: { surface: '#c4552f', surround: '#b34a28', lines: '#f6efe6', accent: '#2f6b4f', sky: '#7cb2e6', skyHorizon: '#f7dcb8' }, time: 'golden',
  },
  {
    id: 'grass', name: 'Ashgrove Lawn', location: 'Kingsmere', surfaceLabel: 'Grass',
    physics: { restitution: 0.7, friction: 0.42, footing: 0.98 },
    palette: { surface: '#4f9a3a', surround: '#468a33', lines: '#ffffff', accent: '#4a2a6b', sky: '#86b8ec', skyHorizon: '#e6f0f5' }, time: 'day',
  },
  {
    id: 'night', name: 'Neon Pavilion', location: 'Arcadia', surfaceLabel: 'Indoor Hard',
    physics: { restitution: 0.78, friction: 0.5, footing: 1 },
    palette: { surface: '#16224f', surround: '#0c1433', lines: '#e8f7ff', accent: '#c6ff3d', sky: '#04060f', skyHorizon: '#141a3a' }, time: 'night',
  },
] as const;

export const characterById = (id: string): CharacterDef => CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]!;
export const courtById = (id: string): CourtDef => COURTS.find((c) => c.id === id) ?? COURTS[0]!;

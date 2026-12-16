// Filled in by apps/web/src/i18n (UI strings live with the UI). This module keeps the language list shared.
import type { Lang } from './settings';
export const LANGS: readonly Lang[] = ['en', 'sl', 'it'] as const;
export const LANG_NAMES: Record<Lang, string> = { en: 'English', sl: 'Slovenščina', it: 'Italiano' };

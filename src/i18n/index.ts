import type { LanguageCode } from '../types/domain.ts';
import { en, type TranslationSet } from './en.ts';
import { hi } from './hi.ts';
import { te } from './te.ts';

export type { TranslationSet };

const DICTIONARIES: Record<LanguageCode, TranslationSet> = { en, hi, te };

export function getTranslations(lang: LanguageCode): TranslationSet {
  return DICTIONARIES[lang] ?? en;
}

export const LANGUAGE_OPTIONS: { code: LanguageCode; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'hi', label: 'हिं' },
  { code: 'te', label: 'తె' },
];

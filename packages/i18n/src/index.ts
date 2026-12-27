import { en } from './en.js';
import { rw } from './rw.js';
import { fr } from './fr.js';
import { SUPPORTED_LANGUAGES, type Dict, type Language } from './types.js';

export { SUPPORTED_LANGUAGES, type Dict, type Language };
export const dictionaries: Record<Language, Dict> = { en, rw, fr };

export function isSupportedLanguage(value: string): value is Language {
  return value === 'en' || value === 'rw' || value === 'fr';
}

export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) =>
    vars[key] !== undefined ? String(vars[key]) : `{{${key}}}`,
  );
}

/** Translate a key with fallback to English, then the raw key. */
export function translate(
  lang: Language,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const dict = dictionaries[lang] ?? en;
  const value = dict[key] ?? en[key] ?? key;
  return interpolate(value, vars);
}

export function createTranslator(lang: Language) {
  return (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
}

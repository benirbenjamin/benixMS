export type Dict = Record<string, string>;
export type Language = 'rw' | 'en' | 'fr';

export const SUPPORTED_LANGUAGES: { code: Language; label: string; nativeLabel: string }[] = [
  { code: 'rw', label: 'Kinyarwanda', nativeLabel: 'Ikinyarwanda' },
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'fr', label: 'French', nativeLabel: 'Français' },
];

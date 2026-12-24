import ar from './ar.json';
import en from './en.json';

export type Lang = 'en' | 'ar';
export type Key = keyof typeof en;
const words: Record<Lang, Record<Key, string>> = { en, ar };

export const digits = (n: number, lang: Lang) => new Intl.NumberFormat(lang === 'ar' ? 'ar-AE-u-nu-arab' : 'en', { maximumFractionDigits: 1 }).format(n);

/** A value may be a function of the language, so names and distances switch with the page. */
export type Values = Record<string, number | string | ((lang: Lang) => string)>;
/** A walking distance: metres below a kilometre, then kilometres, to one decimal below five. */
export const distance = (metres: number) => (lang: Lang) => (metres < 995 ? text(lang, 'm', { n: Math.round(metres / 10) * 10 }) : text(lang, 'km', { n: metres < 4950 ? Math.round(metres / 100) / 10 : Math.round(metres / 1000) }));

export function text(lang: Lang, key: Key, values: Values = {}) {
  return words[lang][key].replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = values[k];
    return typeof v === 'number' ? digits(v, lang) : typeof v === 'function' ? v(lang) : (v ?? '');
  });
}

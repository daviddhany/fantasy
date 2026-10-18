import { EN } from "./dict-en";

export type Locale = "ar" | "en";
export const LOCALES: Locale[] = ["ar", "en"];
export const DEFAULT_LOCALE: Locale = "ar";
export const LOCALE_COOKIE = "locale";
export const isLocale = (v: unknown): v is Locale => v === "ar" || v === "en";
export const dirOf = (l: Locale) => (l === "ar" ? "rtl" : "ltr");

export type Vars = Record<string, string | number>;

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);

// Templates ("... {n} ...") are matched against already-interpolated messages coming from the rules engine.
const TEMPLATES = Object.entries(EN)
  .filter(([k]) => /\{\w+\}/.test(k))
  .map(([k, v]) => {
    const names: string[] = [];
    const rx = new RegExp(
      "^" +
        k
          .split(/(\{\w+\})/)
          .map((part) => {
            const m = /^\{(\w+)\}$/.exec(part);
            if (m) {
              names.push(m[1]);
              return "(.+?)";
            }
            return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          })
          .join("") +
        "$",
    );
    return { rx, names, en: v };
  });

/** Arabic source text is the key. `ar` returns it unchanged; `en` returns the dictionary entry (or the source). */
export function translate(locale: Locale, ar: string, vars?: Vars): string {
  if (locale === "ar") return fill(ar, vars);
  return fill(EN[ar] ?? ar, vars);
}

/** For messages that were interpolated before translation (engine / validation errors). */
export function translateMessage(locale: Locale, message: string): string {
  if (locale === "ar") return message;
  if (EN[message]) return EN[message];
  for (const t of TEMPLATES) {
    const m = t.rx.exec(message);
    if (m) return fill(t.en, Object.fromEntries(t.names.map((n, i) => [n, EN[m[i + 1]] ?? m[i + 1]])));
  }
  return message;
}

export interface T {
  (ar: string, vars?: Vars): string;
  msg: (message: string) => string;
  /** Stored names created by the system ("الجولة 3", the standard activity names) shown in the viewer's language. */
  data: (name: string) => string;
  locale: Locale;
}

export function makeT(locale: Locale): T {
  const t = ((ar: string, vars?: Vars) => translate(locale, ar, vars)) as T;
  t.msg = (m) => translateMessage(locale, m);
  t.data = (name) => {
    if (locale === "ar") return name;
    const m = /^الجولة (d+)$/.exec(name);
    return m ? fill(EN["الجولة {n}"], { n: m[1] }) : EN[name] ?? name;
  };
  t.locale = locale;
  return t;
}

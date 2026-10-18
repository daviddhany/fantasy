"use client";

import * as React from "react";
import { DEFAULT_LOCALE, makeT, type Locale, type T } from "./core";

const Ctx = React.createContext<{ locale: Locale; t: T }>({ locale: DEFAULT_LOCALE, t: makeT(DEFAULT_LOCALE) });

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  const value = React.useMemo(() => ({ locale, t: makeT(locale) }), [locale]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useT = (): T => React.useContext(Ctx).t;
export const useLocale = (): Locale => React.useContext(Ctx).locale;

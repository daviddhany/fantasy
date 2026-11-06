import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Western digits keep columns aligned in tables; Arabic text stays Arabic. */
export const fmt = (n: number) => new Intl.NumberFormat("en-US").format(n);

/** What a name looks like to a search box: no case, no Arabic diacritics, one form of alef/yaa. */
export const searchKey = (s: string): string =>
  s
    .normalize("NFKD")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .toLowerCase()
    .trim();

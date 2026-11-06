import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Western digits keep columns aligned in tables; Arabic text stays Arabic. */
export const fmt = (n: number) => new Intl.NumberFormat("en-US").format(n);

const chr = (...codes: number[]) => String.fromCharCode(...codes);
const MARKS = new RegExp("[" + chr(0x64b) + "-" + chr(0x65f, 0x670, 0x640) + "]", "g"); // Arabic diacritics and tatweel
const ALEF = new RegExp("[" + chr(0x623, 0x625, 0x622) + "]", "g");

/** What a name looks like to a search box: no case, no Arabic diacritics, one form of alef/yaa. */
export const searchKey = (s: string): string =>
  s
    .normalize("NFKD")
    .replace(MARKS, "")
    .replace(ALEF, chr(0x627))
    .replace(new RegExp(chr(0x649), "g"), chr(0x64a))
    .toLowerCase()
    .trim();

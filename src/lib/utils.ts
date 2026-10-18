import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Western digits keep columns aligned in tables; Arabic text stays Arabic. */
export const fmt = (n: number) => new Intl.NumberFormat("en-US").format(n);

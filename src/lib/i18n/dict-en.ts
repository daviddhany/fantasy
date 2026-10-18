import { EN_COMPONENTS } from "./dict-en-components";
import { EN_ENGINE } from "./dict-en-engine";
import { EN_FEATURES } from "./dict-en-features";
import { EN_PAGES } from "./dict-en-pages";

// Arabic source text -> English. Keys with {name} placeholders are templates.
export const EN: Record<string, string> = { ...EN_ENGINE, ...EN_COMPONENTS, ...EN_PAGES, ...EN_FEATURES };

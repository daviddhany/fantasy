import fs from "node:fs";
import { EN } from "../src/lib/i18n/dict-en";
import { extract, normalizeKey } from "../tests/support/i18n-extract";

// Lists Arabic strings that have no English entry yet:  npx tsx scripts/i18n-missing.ts [out.json]
const have = new Set(Object.keys(EN).map(normalizeKey));
const missing = new Map<string, string>();
for (const f of extract()) if (!have.has(normalizeKey(f.key)) && !missing.has(f.key)) missing.set(f.key, f.file);
const rows = [...missing].map(([key, file]) => ({ key, file }));
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(rows, null, 1));
console.log(`${rows.length} missing`);

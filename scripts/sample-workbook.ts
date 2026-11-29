import fs from "node:fs";
import { buildStyledWorkbook } from "../src/lib/sheets/styled";
import { buildDemoState } from "../src/lib/testing/demo-data";

// Writes a sample of the colourful Excel file from demo data:  npx tsx scripts/sample-workbook.ts
const now = new Date();
buildStyledWorkbook(buildDemoState(now, "sample-only-1234"), new Map(), now).then((buf) => {
  fs.mkdirSync("shots", { recursive: true });
  fs.writeFileSync("shots/league-data-sample.xlsx", buf);
  console.log(`shots/league-data-sample.xlsx (${buf.length} bytes)`);
});

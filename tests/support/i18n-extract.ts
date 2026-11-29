import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

// Finds every Arabic string in the application source, so tests can guarantee that the English
// dictionary is complete and that no Arabic text is printed without going through t().

const AR = /[؀-ۿ]/;
const ROOT = path.join(__dirname, "..", "..", "src");

/** Arabic text that is stored data / seed content, not UI chrome. */
const EXEMPT_FILES = [/app[\\/]api[\\/]export[\\/]/, /lib[\\/]sheets[\\/](tables|styled)\.ts$/, /lib[\\/]testing[\\/]/, /lib[\\/]i18n[\\/]dict-en\.ts$/, /lib[\\/]domain[\\/]bootstrap\.ts$/];
const EXEMPT_STRINGS = new Set(["موسم دوري الأبطال", "اتعدّل من الشيت", "كلمات السر"]);

export interface Found {
  key: string;
  file: string;
  kind: "literal" | "jsx-text" | "jsx-attr" | "template";
  wrapped: boolean;
}

const norm = (s: string) => s.replace(/\$\{[^}]*\}/g, "{}").replace(/\{\w+\}/g, "{}");
export const normalizeKey = (s: string) => s.replace(/\{\w+\}/g, "{}");

function files(dir: string): string[] {
  return fs.readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(p) && !EXEMPT_FILES.some((r) => r.test(p)) ? [p] : [];
  });
}

export function extract(): Found[] {
  const out: Found[] = [];
  for (const file of files(ROOT)) {
    const text = fs.readFileSync(file, "utf8");
    if (!AR.test(text)) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const rel = path.relative(ROOT, file).replace(/\\/g, "/");
    const inT = (n: ts.Node) => {
      const p = n.parent;
      return !!p && ts.isCallExpression(p) && ts.isIdentifier(p.expression) && p.expression.text === "t";
    };
    const visit = (n: ts.Node) => {
      if (ts.isImportDeclaration(n)) return;
      if (ts.isJsxText(n) && AR.test(n.text)) {
        out.push({ key: n.text.trim().replace(/\s+/g, " "), file: rel, kind: "jsx-text", wrapped: false });
        return;
      }
      if (ts.isJsxAttribute(n) && n.initializer && ts.isStringLiteral(n.initializer) && AR.test(n.initializer.text)) {
        out.push({ key: n.initializer.text, file: rel, kind: "jsx-attr", wrapped: false });
        return;
      }
      if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && AR.test(n.text)) {
        out.push({ key: n.text, file: rel, kind: "literal", wrapped: inT(n) });
        return;
      }
      if (ts.isTemplateExpression(n)) {
        const raw = norm(text.slice(n.getStart() + 1, n.getEnd() - 1));
        if (AR.test(raw)) {
          out.push({ key: raw, file: rel, kind: "template", wrapped: false });
          return;
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out.filter((f) => !EXEMPT_STRINGS.has(f.key));
}

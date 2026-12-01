/**
 * Guard: every user-facing string lives in src/copy.ts. Fails on a prose
 * literal in a component: JSX text, a text attribute, or a string literal that
 * reads like words for a person.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname);

/** Literals that are not copy: font names, site attribution (data), developer errors. */
const ALLOWED = [/IBM Plex/, /^Tunes and sheet music from The Session$/, / must be used (?:inside|within) /];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return p.endsWith(".tsx") ? [p] : [];
  });
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
}

const allowed = (s: string) => ALLOWED.some((re) => re.test(s.trim()));

export function proseLiterals(src: string): string[] {
  const code = stripComments(src);
  const hits: string[] = [];
  // JSX text on its own line, right after a tag: `<button>` then `  Save changes`
  const lines = code.split("\n").map((l) => l.trim());
  lines.forEach((t, i) => {
    const prev = lines[i - 1] ?? "";
    if (/^[A-Za-z’'][^=;(){}<>"`]*$/.test(t) && /[A-Za-z]{2,}/.test(t) && /[^=]>$/.test(prev)) hits.push(t);
  });
  // JSX text between tags: `>Save<`, `> Save {`
  for (const m of code.matchAll(/(?<![=-])>\s*([A-Za-z’'][^<>{}=;]*?)\s*[<{]/g)) {
    if (/^[A-Z][a-z]/.test(m[1]) || /[a-z]{2,}\s+[a-z]{2,}/i.test(m[1])) hits.push(m[1]);
  }
  // Text attributes: aria-label="…", placeholder="…", title="…", label="…", alt="…"
  for (const m of code.matchAll(/\b(aria-label|placeholder|title|label|alt)="([^"]*[A-Za-z][^"]*)"/g)) hits.push(m[2]);
  // String and template literals that read as words: "Couldn’t save.", `Show ${n} more`
  for (const m of code.matchAll(/(["`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)) {
    const s = m[2].replace(/\$\{[^}]*\}/g, "");
    if (/[A-Z][a-z’']+\s+[a-z]/.test(s) || /[a-z][.?!…]$/.test(s) || /\b(?:a|the|your|of|to)\s+[a-z]/i.test(s)) hits.push(m[2]);
  }
  return [...new Set(hits)].filter((h) => !allowed(h));
}

describe("copy lives in src/copy.ts", () => {
  for (const file of files(SRC)) {
    it(relative(SRC, file), () => {
      expect(proseLiterals(readFileSync(file, "utf8"))).toEqual([]);
    });
  }

  it("catches a prose literal", () => {
    expect(proseLiterals(`<p className="small">Nothing due today.</p>`)).not.toEqual([]);
    expect(proseLiterals(`<button aria-label="Clear search" />`)).not.toEqual([]);
    expect(proseLiterals(`setError("Couldn’t save. Try again.");`)).not.toEqual([]);
    expect(proseLiterals(`<span>\n  Keep learning\n</span>`)).not.toEqual([]);
  });
});

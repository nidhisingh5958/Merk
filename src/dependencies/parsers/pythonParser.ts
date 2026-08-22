import type { RawImport, SourceFile } from './types';

/**
 * Python import extraction.
 *
 * Like Dart (see dartParser.ts), there's no mature pure-JS Python AST
 * parser available without native bindings (e.g. tree-sitter), which would
 * add real native-module packaging risk to a VS Code extension for what
 * this phase needs. Python import statements are simple enough to match
 * reliably line by line instead: unlike a Dart directive, everything
 * resolution needs — the module being imported from — is always fully
 * present on a statement's *first* physical line, even for a parenthesized
 * multi-line `from x import (a, b, c)` list. So this never needs to track
 * multi-line continuations: it matches each line independently, and lines
 * that are just continuations of an import list simply match nothing,
 * which is exactly the desired outcome.
 */

const IMPORT_RE = /^import\s+(.+)$/;
const FROM_IMPORT_RE = /^from\s+(\.*)([A-Za-z_][\w.]*)?\s+import\s+/;
const MODULE_RE = /^[A-Za-z_][\w.]*$/;

export const PYTHON_EXTENSIONS = ['py'] as const;

export function parsePython(file: SourceFile): RawImport[] {
  const lines = file.content.split(/\r\n|\r|\n/);
  const imports: RawImport[] = [];

  lines.forEach((rawLine, index) => {
    const line = stripComment(rawLine).trim();
    if (line === '') {
      return;
    }

    const fromMatch = FROM_IMPORT_RE.exec(line);
    if (fromMatch) {
      const [, dots, module] = fromMatch;
      imports.push({
        specifier: dots + (module ?? ''),
        kind: 'import',
        line: index + 1,
        relativeLevel: dots.length,
      });
      return;
    }

    const importMatch = IMPORT_RE.exec(line);
    if (importMatch) {
      for (const entry of importMatch[1].split(',')) {
        const module = entry
          .trim()
          .split(/\s+as\s+/)[0]
          .trim();
        if (MODULE_RE.test(module)) {
          imports.push({ specifier: module, kind: 'import', line: index + 1, relativeLevel: 0 });
        }
      }
    }
  });

  return imports;
}

/** Strips a trailing `#` comment, respecting simple quoted strings so a
 * `#` inside a string literal isn't mistaken for the start of a comment. */
function stripComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '#') {
      return line.slice(0, i);
    }
  }
  return line;
}

import type { RawImport, SourceFile } from './types';

/**
 * Dart import/export/part extraction.
 *
 * There is no mature, actively maintained AST parser for Dart in the npm
 * ecosystem (Dart tooling lives in the Dart SDK itself, not on npm) — the
 * realistic options are a native/WASM Dart analyzer bridge, which is a lot
 * of weight and packaging risk for this phase, or a scoped statement
 * parser. Dart's own grammar makes the latter reliable here: import/
 * export/part directives are *required* to appear as simple, single-line
 * statements before any other declaration in the file (only comments and
 * an optional `library`/`part of` directive may precede them). This walks
 * that fixed "directive prologue" line by line and stops as soon as it
 * sees anything else — real code, not an arbitrary regex sweep over the
 * whole file that could misfire on a directive-shaped string deep inside
 * unrelated code.
 */

const DIRECTIVE_RE = /^(import|export|part)\s+(?:r)?(['"])((?:(?!\2).)*)\2/;
const LIBRARY_OR_PART_OF_RE = /^(library\s|part\s+of\s)/;

export const DART_EXTENSIONS = ['dart'] as const;

export function parseDart(file: SourceFile): RawImport[] {
  const lines = file.content.split(/\r\n|\r|\n/);
  const imports: RawImport[] = [];
  let inBlockComment = false;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();

    if (inBlockComment) {
      const end = line.indexOf('*/');
      if (end === -1) {
        continue;
      }
      line = line.slice(end + 2).trim();
      inBlockComment = false;
    }

    if (line === '' || line.startsWith('//')) {
      continue;
    }

    if (line.startsWith('/*')) {
      const end = line.indexOf('*/', 2);
      if (end === -1) {
        inBlockComment = true;
        continue;
      }
      line = line.slice(end + 2).trim();
      if (line === '') {
        continue;
      }
    }

    if (LIBRARY_OR_PART_OF_RE.test(line)) {
      continue;
    }

    const match = DIRECTIVE_RE.exec(line);
    if (!match) {
      break; // left the directive prologue — nothing after this is a directive
    }

    const [, keyword, , specifier] = match;
    imports.push({
      specifier,
      kind: keyword === 'export' ? 'export' : keyword === 'part' ? 'part' : 'import',
      line: i + 1,
    });
  }

  return imports;
}

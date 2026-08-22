/**
 * Types shared by every language parser. Deliberately minimal and free of
 * `vscode`, React, and any resolution/graph logic — a parser's only job is
 * "given source text, list the import-like references it contains,"
 * exactly as written. Deciding whether a reference points at a real file
 * is resolver.ts's job, not the parser's.
 */

export type ImportKind = 'import' | 'export' | 'require' | 'part';

export interface SourceFile {
  /** Root-relative path, same convention as ProjectNode.path (posix, no
   * leading slash). Used only to pick parsing mode (e.g. .tsx vs .ts) —
   * parsers never touch the filesystem themselves. */
  path: string;
  content: string;
}

export interface RawImport {
  /** The specifier exactly as written in source, e.g. "./x", "package:x/y.dart",
   * ".module", "os". Untouched — resolution/classification happens later. */
  specifier: string;
  kind: ImportKind;
  /** 1-based source line, for future diagnostics/UI. */
  line: number;
  /** Python only: number of leading dots on a `from` import (0 = absolute).
   * Undefined for every other language. */
  relativeLevel?: number;
}

export interface LanguageParser {
  /** Lowercased extensions (no leading dot) this parser accepts. */
  extensions: readonly string[];
  parse(file: SourceFile): RawImport[];
}

import * as ts from 'typescript';
import type { RawImport, SourceFile } from './types';

/**
 * TypeScript/JavaScript import extraction, built on the real TypeScript
 * compiler's parser (`ts.createSourceFile`) rather than regex. The project
 * already depends on `typescript` for its own build tooling, so this reuses
 * a package that's already present instead of adding a second JS/TS parser
 * (e.g. Babel) — and a real AST sidesteps the usual regex traps (specifiers
 * inside comments/strings/template literals, multi-line statements).
 *
 * Only `ts.createSourceFile` is used — never `ts.createProgram` — so this
 * stays a syntactic parse with no cross-file resolution, no type checking,
 * and no tsconfig involvement. Resolution is entirely resolver.ts's job.
 */

export const TYPESCRIPT_EXTENSIONS = ['ts', 'tsx', 'mts', 'cts'] as const;
export const JAVASCRIPT_EXTENSIONS = ['js', 'jsx', 'mjs', 'cjs'] as const;

export function parseTypeScript(file: SourceFile): RawImport[] {
  const sourceFile = ts.createSourceFile(
    file.path,
    file.content,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ false,
    getScriptKind(file.path),
  );

  const imports: RawImport[] = [];

  const record = (specifier: string | undefined, kind: RawImport['kind'], node: ts.Node): void => {
    if (specifier === undefined) {
      return;
    }
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    imports.push({ specifier, kind, line: line + 1 });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      // import x from "./x"; import { x } from "./x"; import * as x from "./x"; import "./x";
      if (ts.isStringLiteral(node.moduleSpecifier)) {
        record(node.moduleSpecifier.text, 'import', node);
      }
    } else if (ts.isExportDeclaration(node)) {
      // export { x } from "./x"; export * from "./x";
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        record(node.moduleSpecifier.text, 'export', node);
      }
    } else if (ts.isImportEqualsDeclaration(node)) {
      // import x = require("./x");
      const ref = node.moduleReference;
      if (
        ts.isExternalModuleReference(ref) &&
        ref.expression &&
        ts.isStringLiteral(ref.expression)
      ) {
        record(ref.expression.text, 'require', node);
      }
    } else if (isRequireCall(node)) {
      record(node.arguments[0].text, 'require', node);
    } else if (isDynamicImportCall(node)) {
      record(node.arguments[0].text, 'import', node);
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return imports;
}

function isRequireCall(
  node: ts.Node,
): node is ts.CallExpression & { arguments: [ts.StringLiteral] } {
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'require' &&
    node.arguments.length === 1 &&
    ts.isStringLiteral(node.arguments[0])
  );
}

function isDynamicImportCall(
  node: ts.Node,
): node is ts.CallExpression & { arguments: [ts.StringLiteral] } {
  return (
    ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword &&
    node.arguments.length >= 1 &&
    ts.isStringLiteral(node.arguments[0])
  );
}

function getScriptKind(path: string): ts.ScriptKind {
  const ext = path.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'tsx':
      return ts.ScriptKind.TSX;
    case 'jsx':
      return ts.ScriptKind.JSX;
    case 'js':
    case 'mjs':
    case 'cjs':
      return ts.ScriptKind.JS;
    default:
      return ts.ScriptKind.TS; // ts, mts, cts
  }
}

import type { ProjectNode, ProjectRoot, ScannerLogger } from '../scanner/types';
import { buildFileOutcome, describeError, parseFile } from './analysis';
import { findCycles } from './cycles';
import type { RawImport } from './parsers/types';
import { buildFileIndex } from './resolver';
import {
  detectLanguage,
  type DependencyEdge,
  type DependencyGraph,
  type DependencyNode,
} from './types';
import type { FileContentReader } from './types';

const noopLogger: ScannerLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export interface DependencyAnalyzerOptions {
  logger?: ScannerLogger;
}

/**
 * Builds a DependencyGraph from an already-scanned ProjectNode tree.
 *
 * Deliberately takes the *tree* WorkspaceScanner already produced rather
 * than walking the filesystem again — see resolver.ts's FileIndex, built
 * once per root straight from that tree. The only new I/O this subsystem
 * does that the scanner didn't is reading file *contents* (the scanner
 * only ever recorded metadata), via the injected FileContentReader — same
 * seam-by-injection pattern as WorkspaceScanner's ScannerFileSystem, for
 * the same reason: it keeps this class testable with an in-memory fake
 * and free of any `vscode` import (see vscodeAdapter.ts for the one file
 * that isn't).
 *
 * This is the *full* analysis path — every supported file gets read,
 * parsed, and resolved. For the "one file changed, don't redo everything"
 * path added in Part 6, see IncrementalAnalyzer, which reuses the same
 * parse/resolve/cycle logic (analysis.ts, cycles.ts) against a persistent
 * DependencyCache instead of starting from nothing each time.
 */
export class DependencyAnalyzer {
  private readonly reader: FileContentReader;
  private readonly logger: ScannerLogger;

  constructor(reader: FileContentReader, options: DependencyAnalyzerOptions = {}) {
    this.reader = reader;
    this.logger = options.logger ?? noopLogger;
  }

  async analyze(roots: readonly ProjectRoot[]): Promise<DependencyGraph> {
    const nodes: DependencyNode[] = [];
    const edges: DependencyEdge[] = [];
    const unresolved: DependencyGraph['unresolvedDependencies'] = [];
    let filesAnalyzed = 0;

    for (const root of roots) {
      const fileIndex = buildFileIndex(root);
      const sourceFiles = collectSourceFiles(root);

      for (const fileNode of sourceFiles) {
        const language = detectLanguage(fileNode.path);
        if (!language) {
          continue; // shouldn't happen — collectSourceFiles already filtered — defensive only
        }

        let content: string;
        try {
          content = await this.reader.readText(root.id, fileNode.path);
        } catch (error) {
          this.logger.warn(`Could not read ${fileNode.path}: ${describeError(error)}`);
          continue;
        }

        filesAnalyzed++;
        const sourceNode: DependencyNode = {
          id: fileNode.id,
          path: fileNode.path,
          language,
          label: fileNode.name,
        };
        nodes.push(sourceNode);

        let rawImports: RawImport[];
        try {
          rawImports = parseFile(language, { path: fileNode.path, content });
        } catch (error) {
          this.logger.warn(`Failed to parse ${fileNode.path}: ${describeError(error)}`);
          continue;
        }

        const outcome = buildFileOutcome(root.id, sourceNode, rawImports, fileIndex);
        edges.push(...outcome.edges);
        unresolved.push(...outcome.unresolved);
      }
    }

    const cycles = findCycles(nodes, edges);

    return {
      nodes,
      edges,
      unresolvedDependencies: unresolved,
      cycles,
      stats: {
        filesAnalyzed,
        dependenciesFound: edges.length + unresolved.length,
        resolvedDependencies: edges.length,
        unresolvedDependencies: unresolved.length,
        circularDependencyCount: cycles.length,
      },
      analyzedAt: new Date().toISOString(),
    };
  }
}

/** Exported for IncrementalAnalyzer.ts (Part 6), which needs the same
 * "which files in this tree are worth analyzing" filter for its own full
 * (re-)analysis pass. */
export function collectSourceFiles(root: ProjectRoot): ProjectNode[] {
  const files: ProjectNode[] = [];
  const visit = (node: ProjectNode): void => {
    if (node.type === 'file') {
      if (detectLanguage(node.path)) {
        files.push(node);
      }
    } else if (node.type === 'directory') {
      for (const child of node.children ?? []) {
        visit(child);
      }
    }
  };
  visit(root);
  return files;
}

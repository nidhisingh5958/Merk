import type { DependencyGraph, FileContentReader } from '../dependencies/types';
import type { ProjectRoot, ScannerLogger } from '../scanner/types';
import { detectArchitecture } from './ArchitectureDetector';
import { detectFramework } from './detectFramework';
import type { FrameworkDetectionContext } from './detectors/types';
import { flattenNodes } from './layerRoles';
import type { ArchitectureAnalysis } from './types';

const noopLogger: ScannerLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export interface ArchitectureAnalyzerOptions {
  logger?: ScannerLogger;
}

/** The small, bounded set of manifest files framework detection ever reads
 * the content of (see detectors/*.ts) — everything else framework
 * detection needs (pubspec.yaml presence, lib/ directory, manage.py, ...)
 * comes straight from the already-scanned tree with zero I/O. Reading
 * these few files per root, only when they exist, is the *only* new I/O
 * this subsystem performs — a handful of small text files, not a
 * filesystem scan (task section 19). */
const MANIFEST_FILENAMES: readonly string[] = [
  'package.json',
  'pubspec.yaml',
  'requirements.txt',
  'pyproject.toml',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
];

/**
 * Orchestrates architecture analysis: given the already-scanned workspace
 * roots and an optional already-computed dependency graph (never triggers
 * either — task section 14/19), reads the handful of manifest files each
 * root actually has, detects that root's framework, then runs the pure
 * ArchitectureDetector against it. One ArchitectureAnalysis per root (task
 * section 15 — never combined across roots).
 */
export class ArchitectureAnalyzer {
  private readonly reader: FileContentReader;
  private readonly logger: ScannerLogger;

  constructor(reader: FileContentReader, options: ArchitectureAnalyzerOptions = {}) {
    this.reader = reader;
    this.logger = options.logger ?? noopLogger;
  }

  async analyze(
    roots: readonly ProjectRoot[],
    dependencyGraph: DependencyGraph | undefined,
  ): Promise<ArchitectureAnalysis[]> {
    const results: ArchitectureAnalysis[] = [];
    for (const root of roots) {
      results.push(await this.analyzeRoot(root, dependencyGraph));
    }
    return results;
  }

  async analyzeRoot(
    root: ProjectRoot,
    dependencyGraph: DependencyGraph | undefined,
  ): Promise<ArchitectureAnalysis> {
    const flatNodes = flattenNodes(root);
    const manifestContents = await this.readPresentManifests(root);

    const context: FrameworkDetectionContext = {
      root,
      flatNodes,
      manifestContent: (relativePath) => manifestContents.get(relativePath),
    };

    const framework = detectFramework(context);
    return detectArchitecture(root, dependencyGraph, framework);
  }

  private async readPresentManifests(root: ProjectRoot): Promise<Map<string, string>> {
    const present = MANIFEST_FILENAMES.filter((name) =>
      root.children?.some((child) => child.type === 'file' && child.name === name),
    );

    const contents = new Map<string, string>();
    for (const name of present) {
      try {
        contents.set(name, await this.reader.readText(root.id, name));
      } catch (error) {
        this.logger.warn(`Architecture analysis: could not read "${name}": ${String(error)}`);
      }
    }
    return contents;
  }
}

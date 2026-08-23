import type { ArchitectureAnalysis } from '../../architecture/types';
import type { DependencyEdge, DependencyGraph, DependencyNode } from '../../dependencies/types';
import { analyzeHealth } from '../../health/HealthAnalyzer';
import type { HealthAnalysis } from '../../health/types';
import type { ProjectNode, ProjectRoot, ScanResult } from '../../scanner/types';
import type { ProjectData } from '../contextBuilder';

/** Shared fixtures for the AI subsystem's tests: a small, realistic
 * LoginScreen -> AuthService -> ApiClient -> HttpClient dependency chain —
 * the exact shape the task's own examples use ("Explain the relationship
 * between LoginScreen and ApiClient", "path from LoginScreen to the
 * backend client"). */

function fileNode(id: string, name: string, path: string): ProjectNode {
  return { id, name, path, type: 'file', extension: name.split('.').pop() };
}
function dirNode(id: string, name: string, path: string, children: ProjectNode[]): ProjectNode {
  return { id, name, path, type: 'directory', children };
}
function depNode(id: string, path: string): DependencyNode {
  return { id, path, language: 'typescript', label: path.split('/').pop() ?? path };
}
function depEdge(source: string, target: string): DependencyEdge {
  return { id: `${source}->${target}`, source, target, importType: 'import', specifier: '' };
}

export const ROOT_ID = 'root';
export const LOGIN_SCREEN = `${ROOT_ID}:src/presentation/LoginScreen.tsx`;
export const AUTH_SERVICE = `${ROOT_ID}:src/domain/AuthService.ts`;
export const API_CLIENT = `${ROOT_ID}:src/data/ApiClient.ts`;
export const HTTP_CLIENT = `${ROOT_ID}:src/data/HttpClient.ts`;
export const UNRELATED = `${ROOT_ID}:src/utils/formatDate.ts`;

export function buildScanResult(): ScanResult {
  const root: ProjectRoot = {
    id: ROOT_ID,
    name: 'demo-app',
    path: '',
    type: 'directory',
    rootIndex: 0,
    children: [
      dirNode(`${ROOT_ID}:src`, 'src', 'src', [
        dirNode(`${ROOT_ID}:src/presentation`, 'presentation', 'src/presentation', [
          fileNode(LOGIN_SCREEN, 'LoginScreen.tsx', 'src/presentation/LoginScreen.tsx'),
        ]),
        dirNode(`${ROOT_ID}:src/domain`, 'domain', 'src/domain', [
          fileNode(AUTH_SERVICE, 'AuthService.ts', 'src/domain/AuthService.ts'),
        ]),
        dirNode(`${ROOT_ID}:src/data`, 'data', 'src/data', [
          fileNode(API_CLIENT, 'ApiClient.ts', 'src/data/ApiClient.ts'),
          fileNode(HTTP_CLIENT, 'HttpClient.ts', 'src/data/HttpClient.ts'),
        ]),
        dirNode(`${ROOT_ID}:src/utils`, 'utils', 'src/utils', [
          fileNode(UNRELATED, 'formatDate.ts', 'src/utils/formatDate.ts'),
        ]),
      ]),
    ],
  };
  return {
    roots: [root],
    stats: { fileCount: 5, directoryCount: 5, symlinkCount: 0, errorCount: 0, durationMs: 1 },
    errors: [],
    scannedAt: new Date().toISOString(),
  };
}

export function buildDependencyGraph(): DependencyGraph {
  return {
    nodes: [
      depNode(LOGIN_SCREEN, 'src/presentation/LoginScreen.tsx'),
      depNode(AUTH_SERVICE, 'src/domain/AuthService.ts'),
      depNode(API_CLIENT, 'src/data/ApiClient.ts'),
      depNode(HTTP_CLIENT, 'src/data/HttpClient.ts'),
      depNode(UNRELATED, 'src/utils/formatDate.ts'),
    ],
    edges: [
      depEdge(LOGIN_SCREEN, AUTH_SERVICE),
      depEdge(AUTH_SERVICE, API_CLIENT),
      depEdge(API_CLIENT, HTTP_CLIENT),
    ],
    unresolvedDependencies: [],
    cycles: [],
    stats: {
      filesAnalyzed: 5,
      dependenciesFound: 3,
      resolvedDependencies: 3,
      unresolvedDependencies: 0,
      circularDependencyCount: 0,
    },
    analyzedAt: new Date().toISOString(),
  };
}

export function buildArchitectureAnalyses(): ArchitectureAnalysis[] {
  return [
    {
      rootId: ROOT_ID,
      rootName: 'demo-app',
      architecture: 'clean-architecture',
      confidence: 'high',
      score: 85,
      evidence: [
        {
          type: 'folder-structure',
          description: 'Presentation/Domain/Data folder separation found',
          strength: 30,
          relatedPaths: ['src/presentation', 'src/domain', 'src/data'],
          relatedNodeIds: [],
        },
      ],
      layers: [
        {
          name: 'Presentation',
          role: 'presentation',
          paths: ['src/presentation'],
          nodeIds: [LOGIN_SCREEN],
        },
        { name: 'Domain', role: 'domain', paths: ['src/domain'], nodeIds: [AUTH_SERVICE] },
        { name: 'Data', role: 'data', paths: ['src/data'], nodeIds: [API_CLIENT, HTTP_CLIENT] },
      ],
      framework: 'react',
      frameworkEvidence: [],
      warnings: [],
      alternatives: [{ architecture: 'layered', score: 40, reason: 'Weaker evidence.' }],
      explanation: 'This project appears to use Clean Architecture.',
      analyzedAt: new Date().toISOString(),
    },
  ];
}

/** Real HealthAnalyzer output over the same fixture graph — reused
 * production logic rather than a hand-shaped HealthAnalysis, so this
 * stays correct if HealthAnalyzer's own shape or scoring ever changes.
 * UNRELATED (formatDate.ts) has no edges at all and isn't entry-point-
 * shaped, so it's reliably isolated regardless of exact hotspot scoring. */
export function buildHealthAnalyses(): HealthAnalysis[] {
  const root = buildScanResult().roots[0];
  const graph = buildDependencyGraph();
  return [analyzeHealth(root, graph, buildArchitectureAnalyses()[0])];
}

export function buildProjectData(): ProjectData {
  return {
    scanResult: buildScanResult(),
    dependencyGraph: buildDependencyGraph(),
    architectureAnalyses: buildArchitectureAnalyses(),
    healthAnalyses: buildHealthAnalyses(),
  };
}

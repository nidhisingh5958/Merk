import type { ProjectNode } from '../scanner/types';
import type { LayerRole } from './types';

/**
 * File-naming evidence (task section 4's "AuthViewModel, UserRepository,
 * AuthController, PaymentService" examples): a lightweight signal, scored
 * far below folder structure or dependency direction — a project can be
 * named however it likes without actually being layered that way, so this
 * only ever contributes a small bonus, never decides a classification on
 * its own (see ArchitectureDetector.ts).
 *
 * Matched as a filename-stem *suffix* against the role name with
 * separators stripped (so `AuthViewModel.dart`, `auth_view_model.dart`,
 * and `auth-view-model.ts` all match `viewmodels`) rather than a substring
 * match anywhere in the name, which would false-positive on unrelated
 * words containing a role name as an infix.
 */
const FILE_NAMING_SUFFIXES: Partial<Record<LayerRole, string>> = {
  viewmodels: 'viewmodel',
  controllers: 'controller',
  services: 'service',
  repositories: 'repository',
  adapters: 'adapter',
  ports: 'port',
};

// Common English words that legitimately end in "port" — excluded so the
// (deliberately short, high-value) 'ports' suffix check doesn't
// false-positive on ordinary filenames like `import.ts` or `report.ts`.
const PORT_FALSE_POSITIVES = ['support', 'report', 'import', 'export', 'transport', 'passport'];

function normalizedStem(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '');
  return stem.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export interface FileNamingMatch {
  role: LayerRole;
  node: ProjectNode;
}

/** Scans a flattened node list for filenames whose stem ends with a role's
 * naming convention. `nodes` is expected to already be flattened (see
 * layerRoles.ts's flattenNodes) — this function does no tree walking of
 * its own, so callers control scope (a whole root vs. just one layer's
 * subtree) without this needing two code paths. */
export function findFileNamingMatches(nodes: readonly ProjectNode[]): FileNamingMatch[] {
  const matches: FileNamingMatch[] = [];
  for (const node of nodes) {
    if (node.type !== 'file') {
      continue;
    }
    const stem = normalizedStem(node.name);
    for (const [role, suffix] of Object.entries(FILE_NAMING_SUFFIXES) as [LayerRole, string][]) {
      if (!stem.endsWith(suffix)) {
        continue;
      }
      if (suffix === 'port' && PORT_FALSE_POSITIVES.some((word) => stem.endsWith(word))) {
        continue;
      }
      matches.push({ role, node });
    }
  }
  return matches;
}

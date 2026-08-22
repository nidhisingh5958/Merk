import type { ProjectNode, ProjectRoot } from '../scanner/types';
import type { LayerRole } from './types';

/**
 * Folder-name aliases recognized for each layer role, lowercase, matched
 * against a directory's own basename exactly (not a substring match — a
 * directory named "presentational-widgets" is not "presentation"). Common
 * naming variants across ecosystems (Flutter/Dart, TS/JS, Python) are
 * included per the task's examples; this is a heuristic list, not
 * exhaustive, and new aliases can be added here without touching any
 * detection logic.
 */
export const LAYER_ROLE_ALIASES: Record<LayerRole, readonly string[]> = {
  presentation: ['presentation', 'ui', 'screens', 'pages'],
  domain: ['domain', 'entities', 'usecases', 'business'],
  data: ['data', 'infrastructure', 'infra'],
  core: ['core', 'common', 'shared', 'kernel'],
  application: ['application'],
  models: ['models', 'model', 'entities'],
  views: ['views', 'view'],
  viewmodels: ['viewmodels', 'viewmodel', 'presenters', 'presenter'],
  controllers: ['controllers', 'controller'],
  services: ['services', 'service'],
  repositories: ['repositories', 'repository', 'repos'],
  features: ['features', 'modules'],
  ports: ['ports', 'port'],
  adapters: ['adapters', 'adapter'],
};

/** Human-readable display label per role, used for both Layer.name and
 * evidence/explanation text — kept separate from the role's own string
 * value since a couple (viewmodels, repositories) don't capitalize
 * cleanly by just uppercasing the first letter. */
export const ROLE_LABELS: Record<LayerRole, string> = {
  presentation: 'Presentation',
  domain: 'Domain',
  data: 'Data',
  core: 'Core',
  application: 'Application',
  models: 'Models',
  views: 'Views',
  viewmodels: 'ViewModels',
  controllers: 'Controllers',
  services: 'Services',
  repositories: 'Repositories',
  features: 'Features',
  ports: 'Ports',
  adapters: 'Adapters',
};

const ALIAS_TO_ROLE = new Map<string, LayerRole>();
for (const [role, aliases] of Object.entries(LAYER_ROLE_ALIASES) as [LayerRole, string[]][]) {
  for (const alias of aliases) {
    ALIAS_TO_ROLE.set(alias, role);
  }
}

export interface LayerDirectoryMatch {
  role: LayerRole;
  node: ProjectNode;
  /** The path of this directory's parent, or "" for a root-level match —
   * used to group matches that are siblings (e.g. lib/presentation and
   * lib/domain share parent "lib"), which is stronger structural evidence
   * than same-named directories scattered unrelated across the tree. */
  parentPath: string;
  depth: number;
}

/**
 * Walks the already-scanned tree (no filesystem access — `root` is the
 * ProjectRoot GraphViewPanel already has from WorkspaceScanner) collecting
 * every directory whose name matches a known layer-role alias. Ignored
 * directories (node_modules, .git, build output, ...) never appear here in
 * the first place — WorkspaceScanner's ignore rules already excluded them
 * from the tree.
 */
export function findLayerDirectories(root: ProjectRoot): LayerDirectoryMatch[] {
  const matches: LayerDirectoryMatch[] = [];

  const walk = (node: ProjectNode, parentPath: string, depth: number): void => {
    if (node.type !== 'directory') {
      return;
    }
    const role = ALIAS_TO_ROLE.get(node.name.toLowerCase());
    if (role) {
      matches.push({ role, node, parentPath, depth });
    }
    for (const child of node.children ?? []) {
      walk(child, node.path, depth + 1);
    }
  };

  for (const child of root.children ?? []) {
    walk(child, root.path, 1);
  }

  return matches;
}

/** Groups layer-role directory matches by their parent path — each group
 * is a candidate "this is one coherent layered structure" set, since
 * matches sharing a parent (e.g. lib/presentation, lib/domain, lib/data)
 * were clearly designed together, unlike same-named directories that
 * happen to exist in unrelated parts of the tree. */
export function groupByParent(
  matches: readonly LayerDirectoryMatch[],
): ReadonlyMap<string, LayerDirectoryMatch[]> {
  const groups = new Map<string, LayerDirectoryMatch[]>();
  for (const match of matches) {
    const list = groups.get(match.parentPath);
    if (list) {
      list.push(match);
    } else {
      groups.set(match.parentPath, [match]);
    }
  }
  return groups;
}

/** Flattens a ProjectNode tree (a root or any subtree) into a flat list —
 * used wherever architecture detection needs to look at every node rather
 * than walk parent/child relationships explicitly (file-naming evidence,
 * layer node-id collection). */
export function flattenNodes(node: ProjectNode): ProjectNode[] {
  const out: ProjectNode[] = [node];
  for (const child of node.children ?? []) {
    out.push(...flattenNodes(child));
  }
  return out;
}

import { IgnoreMatcher } from '../scanner/ignoreRules';

/**
 * Reuses WorkspaceScanner's ignore rules (node_modules, .git, dist, etc. —
 * see scanner/ignoreRules.ts for the canonical list) rather than
 * maintaining a second copy for the watcher, per the task's "respect the
 * *existing* ignore rules." The only new logic here is watcher-specific:
 * IgnoreMatcher.isIgnored() checks one path *segment* at a time during a
 * tree walk, but a watcher event only ever hands us a flat path (e.g.
 * "src/foo/node_modules/bar.ts") with no walk to hook into — so this
 * checks every segment of that path against the same matcher instead.
 *
 * Every segment (including the last) is checked as a *directory* name,
 * even though the last segment is often actually a file: a raw watcher
 * event doesn't reliably tell us which (a 'deleted' path can no longer be
 * stat-ed to find out), and every default-ignored name (node_modules,
 * .git, dist, ...) is a directory name anyway — the goal is "don't
 * process anything under one of these," so treating every segment as a
 * potential match errs toward safety rather than toward missing a whole
 * ignored directory's worth of noisy events.
 */
export function isIgnoredPath(relativePath: string, matcher: IgnoreMatcher): boolean {
  const segments = relativePath.split('/').filter((segment) => segment.length > 0);
  return segments.some((segment) => matcher.isIgnored(segment, 'directory'));
}

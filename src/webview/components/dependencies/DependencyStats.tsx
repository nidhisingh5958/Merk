import type { DependencyGraphStats } from '../../../dependencies/types';

interface DependencyStatsProps {
  stats: DependencyGraphStats;
}

export function DependencyStats({ stats }: DependencyStatsProps): JSX.Element {
  return (
    <div className="dependency-stats" role="status">
      <span className="dependency-stats-title">Dependency Graph</span>
      <span>{stats.filesAnalyzed} files</span>
      <span>{stats.dependenciesFound} dependencies</span>
      <span>{stats.resolvedDependencies} resolved</span>
      <span>{stats.unresolvedDependencies} unresolved</span>
      <span>{stats.circularDependencyCount} cycles</span>
    </div>
  );
}

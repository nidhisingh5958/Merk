import { useMemo } from 'react';
import type { ArchitectureAnalysisState } from '../../hooks/useArchitectureAnalysis';
import type { DependencyGraphState } from '../../hooks/useDependencyGraph';
import type { HealthAnalysisState } from '../../hooks/useHealthAnalysis';
import type { ScanResult } from '../../../scanner/types';
import { buildProjectOverview } from '../../../overview/overviewBuilder';
import type { ViewMode } from '../ModeSwitcher';

interface OverviewViewProps {
  tree: ScanResult;
  graphState: DependencyGraphState;
  activeFileNodeId: string | null;
  healthState: HealthAnalysisState;
  architectureState: ArchitectureAnalysisState;
  onModeChange: (mode: ViewMode) => void;
  onOpenAskMerk: (presetNode?: { nodeId: string; path: string }, presetQuestion?: string) => void;
  onFocusNode: (nodeId: string) => void;
  onHighlightLayer: (nodeIds: readonly string[]) => void;
}

export function OverviewView({
  tree,
  graphState,
  activeFileNodeId,
  healthState,
  architectureState,
  onModeChange,
  onOpenAskMerk,
  onFocusNode,
  onHighlightLayer,
}: OverviewViewProps): JSX.Element {
  const graph = graphState.status === 'ready' ? graphState.graph : undefined;
  const healthAnalysis = healthState.status === 'ready' ? healthState.analyses[0] : undefined;
  const architectureAnalysis =
    architectureState.status === 'ready' ? architectureState.analyses[0] : undefined;

  const overview = useMemo(
    () =>
      buildProjectOverview({
        tree,
        graph,
        architectureAnalysis,
        healthAnalysis,
      }),
    [tree, graph, architectureAnalysis, healthAnalysis],
  );

  const currentFileInfo = useMemo(() => {
    if (!activeFileNodeId) return undefined;
    const match =
      graph?.nodes.find((node) => node.id === activeFileNodeId) ??
      healthAnalysis?.coupling.find((node) => node.nodeId === activeFileNodeId) ??
      undefined;
    if (!match) return undefined;
    return {
      path: 'path' in match ? match.path : activeFileNodeId,
      incoming: 'incomingDegree' in match ? match.incomingDegree : 0,
      outgoing: 'outgoingDegree' in match ? match.outgoingDegree : 0,
    };
  }, [activeFileNodeId, graph, healthAnalysis]);

  return (
    <div className="overview-view">
      <div className="overview-shell">
        <section className="overview-card overview-card--wide">
          <div className="overview-header-row">
            <div>
              <div className="overview-label">Project</div>
              <h2>{overview.projectName}</h2>
            </div>
            <div className="overview-meta">
              <div>{overview.workspaceRoot}</div>
              <div>{overview.framework}</div>
              <div>{overview.architecture}</div>
            </div>
          </div>
          <div className="overview-quick-actions">
            <button type="button" onClick={() => onModeChange('structure')}>
              Explore Structure
            </button>
            <button type="button" onClick={() => onModeChange('dependencies')}>
              Explore Dependencies
            </button>
            <button type="button" onClick={() => onModeChange('architecture')}>
              View Architecture
            </button>
            <button type="button" onClick={() => onModeChange('insights')}>
              View Insights
            </button>
            <button type="button" onClick={() => onOpenAskMerk(undefined, 'Explain this project')}>
              Ask Merk
            </button>
          </div>
        </section>

        <div className="overview-grid">
          <section className="overview-card">
            <h3>Project Statistics</h3>
            <div className="overview-stats-grid">
              <div>
                <strong>{overview.stats.files}</strong>
                <span>Files</span>
              </div>
              <div>
                <strong>{overview.stats.directories}</strong>
                <span>Directories</span>
              </div>
              <div>
                <strong>{overview.stats.sourceFiles}</strong>
                <span>Source files</span>
              </div>
              <div>
                <strong>{overview.stats.dependencies}</strong>
                <span>Dependencies</span>
              </div>
              <div>
                <strong>{overview.stats.dependencyEdges}</strong>
                <span>Edges</span>
              </div>
              <div>
                <strong>{overview.stats.cycles}</strong>
                <span>Cycles</span>
              </div>
              <div>
                <strong>{overview.stats.isolatedFiles}</strong>
                <span>Isolated</span>
              </div>
            </div>
          </section>

          <section className="overview-card">
            <h3>Language Distribution</h3>
            <div className="overview-language-list">
              {overview.languages.map((language) => (
                <div key={language.label} className="overview-language-row">
                  <div className="overview-language-label-row">
                    <span>{language.label}</span>
                    <span>{language.percentage}%</span>
                  </div>
                  <div className="overview-language-track">
                    <div
                      className="overview-language-fill"
                      style={{ width: `${language.percentage}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="overview-grid">
          <section className="overview-card">
            <h3>Project Areas</h3>
            <ul className="overview-list">
              {overview.projectAreas.map((area) => (
                <li key={area.path}>
                  <button type="button" onClick={() => onModeChange('structure')}>
                    {area.name}
                  </button>
                  <span>{area.sourceFiles} source files</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="overview-card">
            <h3>Likely Entry Points</h3>
            <ul className="overview-list">
              {overview.entryPoints.map((entry) => (
                <li key={entry.path}>
                  <button
                    type="button"
                    onClick={() =>
                      onFocusNode(
                        entry.path.startsWith('root:') ? entry.path : `root:${entry.path}`,
                      )
                    }
                  >
                    {entry.label}
                  </button>
                  <span>{entry.path}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="overview-grid">
          <section className="overview-card">
            <h3>Highly Connected Modules</h3>
            <ul className="overview-list">
              {overview.importantModules.map((module) => (
                <li key={module.path}>
                  <button
                    type="button"
                    onClick={() =>
                      onFocusNode(
                        module.path.startsWith('root:') ? module.path : `root:${module.path}`,
                      )
                    }
                  >
                    {module.path.split('/').pop()}
                  </button>
                  <span>{module.dependents} dependents</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="overview-card">
            <h3>Architecture</h3>
            <div className="overview-summary-block">
              <strong>{overview.architecture}</strong>
              {overview.architectureScore !== undefined && (
                <span>{overview.architectureScore}/100</span>
              )}
            </div>
            <p>
              {overview.architectureScore !== undefined
                ? 'Heuristic confidence'
                : 'Merk did not find enough structural evidence for a dominant architecture.'}
            </p>
            <button type="button" onClick={() => onModeChange('architecture')}>
              View Architecture
            </button>
          </section>
        </div>

        <div className="overview-grid">
          <section className="overview-card">
            <h3>Structural Health</h3>
            <div className="overview-summary-block">
              <strong>{overview.healthScore} / 100</strong>
            </div>
            <p>{overview.healthDisclaimer}</p>
            <button type="button" onClick={() => onModeChange('insights')}>
              View Insights
            </button>
          </section>

          <section className="overview-card">
            <h3>Dependency Cycles</h3>
            {overview.cycles.count > 0 ? (
              <>
                <p>{overview.cycles.count} cycle(s) detected</p>
                <ul className="overview-list overview-list--compact">
                  {overview.cycles.samples.map((sample, index) => (
                    <li key={`${sample}-${index}`}>
                      <button type="button" onClick={() => onModeChange('dependencies')}>
                        {sample}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>No dependency cycles detected</p>
            )}
          </section>
        </div>

        {overview.warnings.count > 0 && (
          <section className="overview-card overview-card--wide">
            <h3>Architecture Warnings</h3>
            <p>{overview.warnings.count} potential boundary issues</p>
            <ul className="overview-list overview-list--compact">
              {overview.warnings.items.map((warning, index) => (
                <li key={`${warning.message}-${index}`}>
                  <span>{warning.message}</span>
                  <button
                    type="button"
                    onClick={() => {
                      onModeChange('architecture');
                      onHighlightLayer(warning.relatedNodeIds);
                    }}
                  >
                    View Architecture
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="overview-card overview-card--wide">
          <h3>Recommended Exploration</h3>
          <div className="overview-recommendations">
            {overview.recommendations.length > 0 ? (
              overview.recommendations.map((recommendation, index) => (
                <button
                  key={`${recommendation}-${index}`}
                  type="button"
                  onClick={() => onModeChange('insights')}
                >
                  {recommendation}
                </button>
              ))
            ) : (
              <>
                <button type="button" onClick={() => onModeChange('structure')}>
                  Explore highly connected modules
                </button>
                <button type="button" onClick={() => onModeChange('dependencies')}>
                  Inspect dependency cycles
                </button>
                <button type="button" onClick={() => onModeChange('architecture')}>
                  Review architecture boundaries
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAskMerk(undefined, 'What should I understand first?')}
                >
                  Ask Merk
                </button>
              </>
            )}
          </div>
        </section>

        {currentFileInfo && (
          <section className="overview-card overview-card--wide">
            <h3>Current File</h3>
            <div className="overview-current-file">
              <div>
                <strong>{currentFileInfo.path.split('/').pop()}</strong>
                <span>{currentFileInfo.path}</span>
              </div>
              <div>
                <span>{currentFileInfo.incoming} dependents</span>
                <span>{currentFileInfo.outgoing} dependencies</span>
              </div>
              <button type="button" onClick={() => onFocusNode(activeFileNodeId!)}>
                Focus in Graph
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

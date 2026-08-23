import { useMemo, useState } from 'react';
import type { HealthAnalysisState } from '../../hooks/useHealthAnalysis';
import { StatusMessage } from '../StatusMessage';

interface InsightsViewProps {
  healthState: HealthAnalysisState;
  /** Highlights/frames a set of real node ids in the Structure graph —
   * the same mechanism the Architecture panel's layer diagram and Ask
   * Merk's reference buttons already use (task section 11: reuse
   * existing navigation, no separate graph renderer). */
  onHighlightLayer: (nodeIds: readonly string[]) => void;
  /** "Ask Merk about this file" — reused from NodeDetails/DependencyNodeDetails. */
  onAskMerk: (presetNode: { nodeId: string; path: string }) => void;
}

const HOTSPOT_LEVEL_LABELS: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High' };

/**
 * The Insights tab (task section 10) — Overview, Hotspots, Cycles,
 * Architecture, Recommendations, plus a filterable/searchable file list
 * (task sections 13/14). Every insight links back to the existing
 * Structure graph via onHighlightLayer rather than rendering its own
 * graph (task section 11/19) — this view is plain lists and numbers,
 * deliberately not a BI dashboard.
 */
export function InsightsView({
  healthState,
  onHighlightLayer,
  onAskMerk,
}: InsightsViewProps): JSX.Element {
  const [search, setSearch] = useState('');
  const [couplingLevels, setCouplingLevels] = useState<ReadonlySet<'high' | 'medium'>>(new Set());
  const [cyclesOnly, setCyclesOnly] = useState(false);
  const [isolatedOnly, setIsolatedOnly] = useState(false);
  const [architectureWarningsOnly, setArchitectureWarningsOnly] = useState(false);

  const analysis = healthState.status === 'ready' ? healthState.analyses[0] : undefined;

  const cycleNodeIds = useMemo(
    () => new Set(analysis?.cycles.cycles.flatMap((c) => c.nodeIds) ?? []),
    [analysis],
  );
  const isolatedNodeIds = useMemo(
    () => new Set(analysis?.isolatedFiles.map((f) => f.nodeId) ?? []),
    [analysis],
  );
  const warningNodeIds = useMemo(
    () => new Set(analysis?.architectureHealth?.warnings.flatMap((w) => w.relatedNodeIds) ?? []),
    [analysis],
  );

  // A basic filter shortcut, not natural-language search (task section
  // 13): typing one of these words toggles the matching filter; anything
  // else just substring-matches file paths in the list below.
  const handleSearchChange = (value: string): void => {
    setSearch(value);
    const normalized = value.trim().toLowerCase();
    if (normalized === 'hotspots' || normalized === 'hotspot') {
      setCouplingLevels(new Set(['high']));
    } else if (normalized === 'high coupling') {
      setCouplingLevels(new Set(['high']));
    } else if (normalized === 'medium coupling') {
      setCouplingLevels(new Set(['medium']));
    } else if (normalized === 'cycles' || normalized === 'circular') {
      setCyclesOnly(true);
    } else if (normalized === 'isolated' || normalized === 'orphan' || normalized === 'orphans') {
      setIsolatedOnly(true);
    }
  };

  const filteredFiles = useMemo(() => {
    if (!analysis) return [];
    const query = search.trim().toLowerCase();
    const isShortcut = [
      'hotspots',
      'hotspot',
      'high coupling',
      'medium coupling',
      'cycles',
      'circular',
      'isolated',
      'orphan',
      'orphans',
    ].includes(query);
    return analysis.coupling.filter((c) => {
      if (couplingLevels.size > 0 && !couplingLevels.has(c.level as 'high' | 'medium'))
        return false;
      if (cyclesOnly && !cycleNodeIds.has(c.nodeId)) return false;
      if (isolatedOnly && !isolatedNodeIds.has(c.nodeId)) return false;
      if (architectureWarningsOnly && !warningNodeIds.has(c.nodeId)) return false;
      if (query && !isShortcut && !c.path.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [
    analysis,
    search,
    couplingLevels,
    cyclesOnly,
    isolatedOnly,
    architectureWarningsOnly,
    cycleNodeIds,
    isolatedNodeIds,
    warningNodeIds,
  ]);

  const toggleCouplingLevel = (level: 'high' | 'medium'): void => {
    setCouplingLevels((previous) => {
      const next = new Set(previous);
      if (next.has(level)) next.delete(level);
      else next.add(level);
      return next;
    });
  };

  if (healthState.status === 'loading') {
    return <StatusMessage message="Analyzing codebase health…" />;
  }
  if (healthState.status === 'error') {
    return <StatusMessage message={healthState.message} />;
  }
  if (!analysis) {
    return <StatusMessage message="No workspace root to analyze." />;
  }

  const m = analysis.metrics;

  return (
    <div className="insights-view">
      <section className="insights-section insights-overview">
        <h2>Structural Health</h2>
        <div
          className="architecture-score-bar"
          role="progressbar"
          aria-valuenow={analysis.structuralHealth.score}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="architecture-score-bar-fill"
            style={{ width: `${analysis.structuralHealth.score}%` }}
          />
          <span className="architecture-score-label">{analysis.structuralHealth.score} / 100</span>
        </div>
        <p className="insights-disclaimer">{analysis.structuralHealth.disclaimer}</p>
        <div className="insights-overview-grid">
          <div>
            <strong>{m.totalFiles}</strong> Files
          </div>
          <div>
            <strong>{m.totalDependencyEdges}</strong> Dependencies
          </div>
          <div>
            <strong>{m.circularDependencyCount}</strong> Cycles
          </div>
          <div>
            <strong>{m.orphanFileCount}</strong> Isolated
          </div>
          <div>
            <strong>{m.connectedComponentCount}</strong> Components
          </div>
          <div>
            <strong>{m.maxDependencyDepth}</strong> Max depth
          </div>
        </div>
      </section>

      <section className="insights-section">
        <h3>Hotspots</h3>
        {analysis.hotspots.length === 0 ? (
          <p className="status">No structural hotspots detected.</p>
        ) : (
          <ul className="insights-hotspot-list">
            {analysis.hotspots.map((h) => (
              <li key={h.nodeId} className="insights-hotspot-item">
                <div className="insights-hotspot-header">
                  <span className="insights-hotspot-path">{basename(h.path)}</span>
                  <span className={`insights-level insights-level--${h.level}`}>
                    {HOTSPOT_LEVEL_LABELS[h.level]}
                  </span>
                </div>
                <div className="insights-hotspot-meta">
                  {h.incomingDegree} dependents · {h.outgoingDegree} dependencies
                </div>
                <div className="insights-actions">
                  <button type="button" onClick={() => onHighlightLayer([h.nodeId])}>
                    Focus
                  </button>
                  <button
                    type="button"
                    onClick={() => onAskMerk({ nodeId: h.nodeId, path: h.path })}
                  >
                    Ask Merk
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="insights-section">
        <h3>Cycles</h3>
        {analysis.cycles.cycleCount === 0 ? (
          <p className="status">No circular dependencies detected.</p>
        ) : (
          <ul className="insights-cycle-list">
            {analysis.cycles.cycles.map((cycle, i) => (
              <li key={i} className="insights-cycle-item">
                <span>{cycle.paths.map(basename).join(' → ')}</span>
                <button type="button" onClick={() => onHighlightLayer(cycle.nodeIds)}>
                  Show Cycle
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {analysis.architectureHealth && (
        <section className="insights-section">
          <h3>Architecture</h3>
          <div className="insights-overview-grid">
            <div>
              <strong>{analysis.architectureHealth.boundaryViolationCount}</strong> Boundary
              violations
            </div>
            <div>
              <strong>{analysis.architectureHealth.layerCycleCount}</strong> Layer cycles
            </div>
            {analysis.architectureHealth.directionScore !== undefined && (
              <div>
                <strong>{analysis.architectureHealth.directionScore}</strong> / 100 Direction score
              </div>
            )}
          </div>
          {analysis.architectureHealth.warnings.length > 0 && (
            <ul className="insights-cycle-list">
              {analysis.architectureHealth.warnings.map((w, i) => (
                <li key={i} className="insights-cycle-item">
                  <span>{w.message}</span>
                  {w.relatedNodeIds.length > 0 && (
                    <button type="button" onClick={() => onHighlightLayer(w.relatedNodeIds)}>
                      Show Path
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {analysis.recommendations.length > 0 && (
        <section className="insights-section">
          <h3>Recommendations</h3>
          <ul className="insights-recommendation-list">
            {analysis.recommendations.map((r, i) => (
              <li key={i}>
                <span>{r.message}</span>
                {r.relatedNodeIds.length > 0 && (
                  <button type="button" onClick={() => onHighlightLayer(r.relatedNodeIds)}>
                    Focus
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="insights-section">
        <h3>Files</h3>
        <div className="insights-filter-bar">
          <input
            type="text"
            placeholder="Search files, or try: hotspots, cycles, isolated"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
          />
          <label className="filter-option">
            <input
              type="checkbox"
              checked={couplingLevels.has('high')}
              onChange={() => toggleCouplingLevel('high')}
            />
            High coupling
          </label>
          <label className="filter-option">
            <input
              type="checkbox"
              checked={couplingLevels.has('medium')}
              onChange={() => toggleCouplingLevel('medium')}
            />
            Medium coupling
          </label>
          <label className="filter-option">
            <input
              type="checkbox"
              checked={cyclesOnly}
              onChange={(e) => setCyclesOnly(e.target.checked)}
            />
            Cycles
          </label>
          <label className="filter-option">
            <input
              type="checkbox"
              checked={isolatedOnly}
              onChange={(e) => setIsolatedOnly(e.target.checked)}
            />
            Isolated
          </label>
          {analysis.architectureHealth && (
            <label className="filter-option">
              <input
                type="checkbox"
                checked={architectureWarningsOnly}
                onChange={(e) => setArchitectureWarningsOnly(e.target.checked)}
              />
              Architecture warnings
            </label>
          )}
        </div>
        <ul className="insights-file-list">
          {filteredFiles.map((c) => (
            <li key={c.nodeId} className="insights-file-item">
              <span className="insights-file-path">{c.path}</span>
              <span className={`insights-level insights-level--${c.level}`}>{c.level}</span>
              <span className="insights-file-degree">
                {c.incomingDegree} in / {c.outgoingDegree} out
              </span>
              <button type="button" onClick={() => onHighlightLayer([c.nodeId])}>
                Focus
              </button>
            </li>
          ))}
        </ul>
        {filteredFiles.length === 0 && (
          <p className="status">No files match the current filters.</p>
        )}
      </section>
    </div>
  );
}

function basename(filePath: string): string {
  return filePath.split('/').pop() ?? filePath;
}

import { useState } from 'react';
import type { ConfidenceLevel, Layer } from '../../../architecture/types';
import { ARCHITECTURE_PATTERNS } from '../../../architecture/architecturePatterns';
import { useArchitectureAnalysis } from '../../hooks/useArchitectureAnalysis';
import { StatusMessage } from '../StatusMessage';
import { ARCHITECTURE_LABELS, FRAMEWORK_LABELS } from './architectureLabels';
import { ArchitectureLayerDiagram } from './ArchitectureLayerDiagram';

interface ArchitectureViewProps {
  /** Switches to Structure mode and highlights the given node ids —
   * MerkWorkspace owns that cross-mode wiring (task section 10: clicking a
   * layer highlights its real nodes in the existing graph). */
  onHighlightLayer: (nodeIds: readonly string[]) => void;
}

const CONFIDENCE_LABELS: Record<ConfidenceLevel, string> = {
  low: 'Low confidence',
  medium: 'Medium confidence',
  high: 'High confidence',
};

const PATTERN_ORDER = new Map(ARCHITECTURE_PATTERNS.map((def) => [def.pattern, def.order]));

export function ArchitectureView({ onHighlightLayer }: ArchitectureViewProps): JSX.Element {
  const state = useArchitectureAnalysis();
  const [selectedRootId, setSelectedRootId] = useState<string | null>(null);
  const [selectedLayerRole, setSelectedLayerRole] = useState<string | null>(null);

  if (state.status === 'loading') {
    return <StatusMessage message="Analyzing architecture…" />;
  }
  if (state.status === 'error') {
    return <StatusMessage message={state.message} />;
  }
  if (state.analyses.length === 0) {
    return <StatusMessage message="No workspace root to analyze." />;
  }

  const analysis = state.analyses.find((a) => a.rootId === selectedRootId) ?? state.analyses[0];

  const orderedLayers = orderLayers(analysis.layers, PATTERN_ORDER.get(analysis.architecture));
  const hasDirection = PATTERN_ORDER.get(analysis.architecture) !== undefined;

  const handleSelectLayer = (layer: Layer): void => {
    setSelectedLayerRole(layer.role);
    onHighlightLayer(layer.nodeIds);
  };

  return (
    <div className="architecture-view">
      {state.analyses.length > 1 && (
        <div className="architecture-root-tabs" role="tablist" aria-label="Workspace root">
          {state.analyses.map((a) => (
            <button
              key={a.rootId}
              type="button"
              role="tab"
              aria-selected={a.rootId === analysis.rootId}
              className={
                a.rootId === analysis.rootId
                  ? 'architecture-root-tab architecture-root-tab--active'
                  : 'architecture-root-tab'
              }
              onClick={() => setSelectedRootId(a.rootId)}
            >
              {a.rootName}
            </button>
          ))}
        </div>
      )}

      <div className="architecture-summary">
        <div className="architecture-summary-title">
          <h2>{ARCHITECTURE_LABELS[analysis.architecture]}</h2>
          <span
            className={`architecture-confidence architecture-confidence--${analysis.confidence}`}
          >
            {CONFIDENCE_LABELS[analysis.confidence]}
          </span>
        </div>
        <div
          className="architecture-score-bar"
          role="progressbar"
          aria-valuenow={analysis.score}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="architecture-score-bar-fill" style={{ width: `${analysis.score}%` }} />
          <span className="architecture-score-label">{analysis.score} / 100</span>
        </div>
        <div className="architecture-framework">
          Framework: <strong>{FRAMEWORK_LABELS[analysis.framework]}</strong>
        </div>
        <p className="architecture-explanation">{analysis.explanation}</p>
      </div>

      {orderedLayers.length > 0 && (
        <section className="architecture-section">
          <h3>Layers</h3>
          <ArchitectureLayerDiagram
            layers={orderedLayers}
            hasDirection={hasDirection}
            selectedRole={selectedLayerRole}
            onSelectLayer={handleSelectLayer}
          />
        </section>
      )}

      {analysis.evidence.length > 0 && (
        <section className="architecture-section">
          <h3>Evidence</h3>
          <ul className="architecture-evidence-list">
            {analysis.evidence.map((item, i) => (
              <li key={i}>
                <span className="architecture-evidence-check" aria-hidden="true">
                  ✓
                </span>
                {item.description}
                <span className="architecture-evidence-strength">+{item.strength}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.warnings.length > 0 && (
        <section className="architecture-section">
          <h3>Warnings</h3>
          <ul className="architecture-warnings-list">
            {analysis.warnings.map((warning, i) => (
              <li key={i}>
                <span className="architecture-warning-icon" aria-hidden="true">
                  !
                </span>
                {warning.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.alternatives.length > 0 && (
        <section className="architecture-section">
          <h3>Alternatives</h3>
          <ul className="architecture-alternatives-list">
            {analysis.alternatives.map((alt) => (
              <li key={alt.architecture}>
                {ARCHITECTURE_LABELS[alt.architecture]} — {alt.score}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Puts layers in the pattern's expected order (outermost/entry-point
 * first) when one exists, so the diagram's arrows read left-to-right in
 * the same direction the dependency-direction evidence was scored
 * against; layers the pattern doesn't order (rare) are appended after. */
function orderLayers(
  layers: readonly Layer[],
  order: readonly Layer['role'][] | undefined,
): Layer[] {
  if (!order) {
    return [...layers];
  }
  const byRole = new Map(layers.map((l) => [l.role, l]));
  const ordered: Layer[] = [];
  for (const role of order) {
    const layer = byRole.get(role);
    if (layer) {
      ordered.push(layer);
      byRole.delete(role);
    }
  }
  ordered.push(...byRole.values());
  return ordered;
}

import type { Layer } from '../../../architecture/types';

interface ArchitectureLayerDiagramProps {
  /** Layers already ordered outermost-first when the pattern has a
   * meaningful direction (see ArchitectureView.tsx, which orders them
   * against the pattern definition's `order` before passing them here);
   * otherwise just displayed in whatever order they were given, with no
   * arrows implying a direction that was never detected. */
  layers: readonly Layer[];
  hasDirection: boolean;
  selectedRole: string | null;
  onSelectLayer: (layer: Layer) => void;
}

/**
 * A compact, static box-and-arrow diagram — deliberately not a second
 * React Flow graph (task section 10: "do not create a completely separate
 * graph renderer"). Clicking a box calls back up to ArchitectureView,
 * which highlights that layer's real nodes in the existing Structure
 * graph rather than this diagram trying to render or link to them itself.
 */
export function ArchitectureLayerDiagram({
  layers,
  hasDirection,
  selectedRole,
  onSelectLayer,
}: ArchitectureLayerDiagramProps): JSX.Element {
  return (
    <div className="architecture-layer-diagram" role="list">
      {layers.map((layer, index) => (
        <div className="architecture-layer-diagram-item" key={layer.role} role="listitem">
          <button
            type="button"
            className={
              layer.role === selectedRole
                ? 'architecture-layer-box architecture-layer-box--selected'
                : 'architecture-layer-box'
            }
            onClick={() => onSelectLayer(layer)}
            title={`Highlight ${layer.name} in the Structure graph`}
          >
            <span className="architecture-layer-box-name">{layer.name}</span>
            <span className="architecture-layer-box-count">
              {layer.nodeIds.length} node{layer.nodeIds.length === 1 ? '' : 's'}
            </span>
          </button>
          {hasDirection && index < layers.length - 1 && (
            <span className="architecture-layer-arrow" aria-hidden="true">
              →
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

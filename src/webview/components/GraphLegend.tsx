export interface LegendItem {
  /** A CSS class matching the real node/edge styling this legend entry
   * describes (e.g. "legend-swatch--directory" mirrors
   * ".project-node--directory"'s colors), so the legend never drifts out
   * of sync with what the graph actually looks like. */
  swatchClassName: string;
  label: string;
}

interface GraphLegendProps {
  items: readonly LegendItem[];
}

/** Compact, mode-appropriate legend — kept unobtrusive (a single row of
 * small swatches, not a panel) per the task's own instruction. */
export function GraphLegend({ items }: GraphLegendProps): JSX.Element {
  return (
    <div className="graph-legend" aria-label="Legend">
      {items.map((item) => (
        <span key={item.label} className="graph-legend-item">
          <span className={`graph-legend-swatch ${item.swatchClassName}`} aria-hidden="true" />
          {item.label}
        </span>
      ))}
    </div>
  );
}

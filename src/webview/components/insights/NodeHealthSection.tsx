import type { NodeHealthInfo } from '../../utils/healthLookup';

/**
 * The per-file health enhancement (task section 12) shared by NodeDetails
 * (Structure mode) and DependencyNodeDetails (Dependency mode) — one
 * small presentational component instead of duplicating the same five
 * lines of markup in both. Renders nothing when health data isn't
 * available yet for this node (see healthLookup.ts).
 */
export function NodeHealthSection({
  info,
}: {
  info: NodeHealthInfo | undefined;
}): JSX.Element | null {
  if (!info) {
    return null;
  }
  return (
    <dl className="node-details-health">
      <dt>Dependents</dt>
      <dd>{info.incomingDegree}</dd>
      <dt>Dependencies</dt>
      <dd>{info.outgoingDegree}</dd>
      <dt>Hotspot</dt>
      <dd>{info.hotspotLevel ? capitalize(info.hotspotLevel) : 'No'}</dd>
      <dt>Cycle</dt>
      <dd>{info.inCycle ? 'Yes' : 'No'}</dd>
    </dl>
  );
}

function capitalize(text: string): string {
  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);
}

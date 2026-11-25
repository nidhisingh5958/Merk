import {
  BaseEdge,
  getBezierPath,
  Position,
  useInternalNode,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react';

/**
 * A "floating" edge: unlike React Flow's default edges, which always
 * connect to a node's *fixed* handle (Top/Bottom here — see
 * ProjectGraphNode.tsx), this computes the actual connection point on
 * each node's border nearest the *other* node, every render. Required for
 * the radial layout (GraphCanvas's `layoutMode="radial"`): a child can sit
 * at any angle around its parent, not just below it, so a fixed
 * Top-to-Bottom handle pair would route every edge as if the tree were
 * still vertical, fighting the radial geometry rather than following it.
 * Standard React Flow recipe (see their "Floating Edges" example) —
 * nothing here is radial-specific, it would work for any layout, but is
 * only wired up for radial mode so the tree layout's existing, already
 * correct top-down edges are untouched.
 */
export function FloatingEdge({
  id,
  source,
  target,
  markerEnd,
  style,
}: EdgeProps): JSX.Element | null {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);

  if (!sourceNode || !targetNode) {
    return null;
  }

  const { sx, sy, tx, ty, sourcePos, targetPos } = getEdgeParams(sourceNode, targetNode);
  const [edgePath] = getBezierPath({
    sourceX: sx,
    sourceY: sy,
    sourcePosition: sourcePos,
    targetX: tx,
    targetY: ty,
    targetPosition: targetPos,
  });

  return <BaseEdge id={id} path={edgePath} markerEnd={markerEnd} style={style} />;
}

/** Where a straight line from `target`'s center crosses `source`'s
 * rectangular border — the point this edge should visually start/end at,
 * rather than a fixed handle. */
function getNodeIntersection(
  intersectionNode: InternalNode,
  targetNode: InternalNode,
): { x: number; y: number } {
  const { width, height } = intersectionNode.measured;
  const intersectionPosition = intersectionNode.internals.positionAbsolute;
  const targetPosition = targetNode.internals.positionAbsolute;

  const w = (width ?? 0) / 2;
  const h = (height ?? 0) / 2;

  const x2 = intersectionPosition.x + w;
  const y2 = intersectionPosition.y + h;
  const x1 = targetPosition.x + (targetNode.measured.width ?? 0) / 2;
  const y1 = targetPosition.y + (targetNode.measured.height ?? 0) / 2;

  const xx1 = (x1 - x2) / (2 * w) - (y1 - y2) / (2 * h);
  const yy1 = (x1 - x2) / (2 * w) + (y1 - y2) / (2 * h);
  const a = 1 / (Math.abs(xx1) + Math.abs(yy1) || 1);
  const xx3 = a * xx1;
  const yy3 = a * yy1;

  return { x: w * (xx3 + yy3) + x2, y: h * (-xx3 + yy3) + y2 };
}

/** Which side of `node`'s box `intersectionPoint` falls on — purely for
 * getBezierPath's curve-direction hint, not for actually anchoring the
 * edge (the intersection point itself already does that). */
function getEdgePosition(node: InternalNode, intersectionPoint: { x: number; y: number }): Position {
  const position = node.internals.positionAbsolute;
  const nx = Math.round(position.x);
  const ny = Math.round(position.y);
  const px = Math.round(intersectionPoint.x);
  const py = Math.round(intersectionPoint.y);

  if (px <= nx + 1) return Position.Left;
  if (px >= nx + (node.measured.width ?? 0) - 1) return Position.Right;
  if (py <= ny + 1) return Position.Top;
  if (py >= ny + (node.measured.height ?? 0) - 1) return Position.Bottom;
  return Position.Top;
}

function getEdgeParams(
  source: InternalNode,
  target: InternalNode,
): { sx: number; sy: number; tx: number; ty: number; sourcePos: Position; targetPos: Position } {
  const sourceIntersectionPoint = getNodeIntersection(source, target);
  const targetIntersectionPoint = getNodeIntersection(target, source);

  return {
    sx: sourceIntersectionPoint.x,
    sy: sourceIntersectionPoint.y,
    tx: targetIntersectionPoint.x,
    ty: targetIntersectionPoint.y,
    sourcePos: getEdgePosition(source, sourceIntersectionPoint),
    targetPos: getEdgePosition(target, targetIntersectionPoint),
  };
}

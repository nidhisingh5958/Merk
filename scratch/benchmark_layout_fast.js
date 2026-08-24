const { stratify, tree } = require('d3-hierarchy');

function computeTreeLayout(graph, options = {}) {
  const dx = 180 + 32;
  const dy = 56 + 80;

  const positions = new Map();
  if (graph.nodes.length === 0) return positions;

  const TOP_LEVEL = Symbol('top-level');
  const childrenByParent = new Map();
  for (const node of graph.nodes) {
    const key = node.parentId ?? TOP_LEVEL;
    const siblings = childrenByParent.get(key);
    if (siblings) siblings.push(node);
    else childrenByParent.set(key, [node]);
  }

  const byId = new Map(graph.nodes.map(node => [node.id, node]));
  const roots = childrenByParent.get(TOP_LEVEL) ?? [];
  const treeLayout = tree().nodeSize([dx, dy]);
  let cursorX = 0;

  for (const root of roots) {
    // Index implementation
    const result = [byId.get(root.id)];
    const queue = [root.id];
    let head = 0;
    while (head < queue.length) {
      const currentId = queue[head++];
      for (const child of childrenByParent.get(currentId) ?? []) {
        result.push(child);
        queue.push(child.id);
      }
    }

    const hierarchyRoot = stratify()
      .id(d => d.id)
      .parentId(d => d.parentId)(result);

    const laidOut = treeLayout(hierarchyRoot);
    const descendants = laidOut.descendants();

    let minX = Infinity, maxX = -Infinity;
    for (const point of descendants) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
    }
    const offsetX = cursorX - minX;
    for (const point of descendants) {
      positions.set(point.data.id, { x: point.x + offsetX, y: point.y });
    }
    cursorX += maxX - minX + dx + 96;
  }
  return positions;
}

function buildGraph(numNodes) {
  const nodes = [];
  for (let i = 0; i < numNodes; i++) {
    nodes.push({ id: `node-${i}`, parentId: i === 0 ? null : `node-${Math.floor((i - 1) / 2)}` });
  }
  return { nodes, edges: [] };
}

for (const size of [100, 500, 1000, 5000, 10000, 20000, 50000, 100000]) {
  const graph = buildGraph(size);
  const start = Date.now();
  computeTreeLayout(graph);
  const duration = Date.now() - start;
  console.log(`Layout ${size} nodes: ${duration}ms`);
}

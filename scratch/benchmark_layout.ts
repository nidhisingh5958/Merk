import { computeTreeLayout } from '../src/graph/layout.ts';

function buildGraph(numNodes: number) {
  const nodes = [];
  for (let i = 0; i < numNodes; i++) {
    nodes.push({
      id: `node-${i}`,
      parentId: i === 0 ? null : `node-${Math.floor((i - 1) / 2)}`,
      depth: 0,
      label: 'node',
      type: 'directory',
      path: 'node'
    });
  }
  return { nodes, edges: [] };
}

for (const size of [100, 500, 1000, 5000, 10000, 20000, 50000]) {
  const graph = buildGraph(size);
  const start = Date.now();
  computeTreeLayout(graph as any);
  const duration = Date.now() - start;
  console.log(`Layout ${size} nodes: ${duration}ms`);
}

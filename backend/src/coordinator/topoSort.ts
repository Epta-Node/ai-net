import type { DAGNode } from "../types/task";

export class CycleDetectedError extends Error {
  constructor(readonly nodeIds: string[]) {
    const participants = [...nodeIds].sort();
    super(`Cycle detected among DAG nodes: ${participants.join(", ")}`);
    this.name = "CycleDetectedError";
    this.nodeIds = participants;
  }
}

/** Return node IDs in deterministic topological order (lexical ID tie-break). */
export function topoSort(nodes: DAGNode[]): string[] {
  const nodesById = new Map<string, DAGNode>();
  for (const node of nodes) {
    if (nodesById.has(node.nodeId)) {
      throw new Error(`Duplicate DAG node ID: ${node.nodeId}`);
    }
    nodesById.set(node.nodeId, node);
  }

  const indegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const node of nodes) {
    const dependencies = [...new Set(node.dependencies)].filter((id) => nodesById.has(id));
    indegree.set(node.nodeId, dependencies.length);
    for (const dependency of dependencies) {
      const downstream = dependents.get(dependency) ?? [];
      downstream.push(node.nodeId);
      dependents.set(dependency, downstream);
    }
  }

  const ready = [...indegree]
    .filter(([, count]) => count === 0)
    .map(([nodeId]) => nodeId)
    .sort();
  const ordered: string[] = [];

  while (ready.length > 0) {
    const nodeId = ready.shift()!;
    ordered.push(nodeId);

    for (const dependent of dependents.get(nodeId) ?? []) {
      const remaining = indegree.get(dependent)! - 1;
      indegree.set(dependent, remaining);
      if (remaining === 0) {
        ready.push(dependent);
        ready.sort();
      }
    }
  }

  if (ordered.length !== nodes.length) {
    const remaining = new Set(nodes.map((node) => node.nodeId).filter((id) => !ordered.includes(id)));
    throw new CycleDetectedError(findCycleNodes(nodesById, remaining));
  }

  return ordered;
}

function findCycleNodes(nodesById: Map<string, DAGNode>, candidates: Set<string>): string[] {
  const state = new Map<string, "visiting" | "visited">();
  const path: string[] = [];

  const visit = (nodeId: string): string[] | undefined => {
    state.set(nodeId, "visiting");
    path.push(nodeId);

    const dependencies = [...new Set(nodesById.get(nodeId)?.dependencies ?? [])]
      .filter((dependency) => candidates.has(dependency))
      .sort();
    for (const dependency of dependencies) {
      if (state.get(dependency) === "visiting") {
        return path.slice(path.indexOf(dependency));
      }
      if (!state.has(dependency)) {
        const cycle = visit(dependency);
        if (cycle) return cycle;
      }
    }

    path.pop();
    state.set(nodeId, "visited");
    return undefined;
  };

  for (const nodeId of [...candidates].sort()) {
    if (!state.has(nodeId)) {
      const cycle = visit(nodeId);
      if (cycle) return cycle;
    }
  }

  return [...candidates].sort();
}
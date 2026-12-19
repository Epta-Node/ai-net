/**
 * DAG (Directed Acyclic Graph) validation and boundary enforcement.
 *
 * Prevents oversized decompositions that exceed task budget and dispatch
 * concurrency expectations. Validates:
 *  - Maximum node count
 *  - Maximum edge count
 *  - Maximum depth
 */

import type { DAGNode } from '../types/task';
import { createLogger } from '../utils/logger';

const log = createLogger({ module: 'coordinator:dagValidator' });

/** Configuration limits for DAG decompositions. */
export interface DAGLimits {
  maxNodes: number;
  maxEdges: number;
  maxDepth: number;
  trimMode: boolean;
}

/** Returned when a DAG exceeds configured size limits. */
export class DAGTooLargeError extends Error {
  constructor(
    readonly reason: 'nodes' | 'edges' | 'depth',
    readonly value: number,
    readonly limit: number,
  ) {
    super(
      `DAG exceeds ${reason} limit: ${value} > ${limit}`
    );
    this.name = 'DAGTooLargeError';
  }
}

/**
 * Calculate the maximum depth of a DAG.
 * Depth is the longest path from any source node (indegree=0) to any sink.
 */
function calculateDepth(nodes: DAGNode[]): number {
  if (nodes.length === 0) return 0;

  const nodesById = new Map(nodes.map(n => [n.nodeId, n]));
  const depths = new Map<string, number>();

  // Find all source nodes (no dependencies)
  const sources = nodes.filter(n => n.dependencies.length === 0 || n.dependencies.every(dep => !nodesById.has(dep)));
  if (sources.length === 0) return 0;

  // BFS to compute depth
  const queue = sources.map(n => ({ nodeId: n.nodeId, depth: 1 }));
  let maxDepth = 1;

  while (queue.length > 0) {
    const { nodeId, depth } = queue.shift()!;
    const existing = depths.get(nodeId);
    if (existing !== undefined && existing >= depth) continue;

    depths.set(nodeId, depth);
    maxDepth = Math.max(maxDepth, depth);

    const node = nodesById.get(nodeId);
    if (!node) continue;

    // Find dependents (nodes that depend on this one)
    for (const other of nodes) {
      if (other.dependencies.includes(nodeId)) {
        queue.push({ nodeId: other.nodeId, depth: depth + 1 });
      }
    }
  }

  return maxDepth;
}

/** Count directed edges in the DAG (each dependency is an edge). */
function countEdges(nodes: DAGNode[]): number {
  const nodesById = new Map(nodes.map(n => [n.nodeId, n]));
  let edges = 0;

  for (const node of nodes) {
    for (const dep of node.dependencies) {
      if (nodesById.has(dep)) {
        edges += 1;
      }
    }
  }

  return edges;
}

/**
 * Validate a DAG against configured limits.
 *
 * Returns the validated DAG (possibly trimmed if trimMode is enabled).
 * Throws DAGTooLargeError if limits are exceeded and trimMode is disabled.
 */
export function validateDAG(dag: DAGNode[], limits: DAGLimits): DAGNode[] {
  if (dag.length === 0) return dag;

  const nodeCount = dag.length;
  const edgeCount = countEdges(dag);
  const depth = calculateDepth(dag);

  // Check limits in order: nodes, edges, depth
  if (nodeCount > limits.maxNodes) {
    const error = new DAGTooLargeError('nodes', nodeCount, limits.maxNodes);
    if (!limits.trimMode) {
      log.warn(
        { nodeCount, limit: limits.maxNodes, trimMode: limits.trimMode },
        'DAG exceeds node limit'
      );
      throw error;
    }
    log.info(
      { nodeCount, limit: limits.maxNodes, trimmed: true },
      'DAG trimmed to node limit'
    );
    return trimDAG(dag, limits);
  }

  if (edgeCount > limits.maxEdges) {
    const error = new DAGTooLargeError('edges', edgeCount, limits.maxEdges);
    if (!limits.trimMode) {
      log.warn(
        { edgeCount, limit: limits.maxEdges, trimMode: limits.trimMode },
        'DAG exceeds edge limit'
      );
      throw error;
    }
    log.info(
      { edgeCount, limit: limits.maxEdges, trimmed: true },
      'DAG trimmed to edge limit'
    );
    return trimDAG(dag, limits);
  }

  if (depth > limits.maxDepth) {
    const error = new DAGTooLargeError('depth', depth, limits.maxDepth);
    if (!limits.trimMode) {
      log.warn(
        { depth, limit: limits.maxDepth, trimMode: limits.trimMode },
        'DAG exceeds depth limit'
      );
      throw error;
    }
    log.info(
      { depth, limit: limits.maxDepth, trimmed: true },
      'DAG trimmed to depth limit'
    );
    return trimDAG(dag, limits);
  }

  return dag;
}

/**
 * Trim a DAG to fit within limits by removing nodes with the lowest priority
 * (nodes closest to the root with the fewest dependencies).
 *
 * This is a greedy approach: keep only the first N nodes by topological order.
 */
function trimDAG(dag: DAGNode[], limits: DAGLimits): DAGNode[] {
  const nodesById = new Map(dag.map(n => [n.nodeId, n]));

  // Sort by topological order: sources first, then nodes with fewer dependencies
  const sorted = [...dag].sort((a, b) => {
    const aDepCount = a.dependencies.filter(d => nodesById.has(d)).length;
    const bDepCount = b.dependencies.filter(d => nodesById.has(d)).length;
    if (aDepCount !== bDepCount) return aDepCount - bDepCount;
    return a.nodeId.localeCompare(b.nodeId);
  });

  // Keep the first maxNodes
  const kept = new Set(sorted.slice(0, limits.maxNodes).map(n => n.nodeId));

  // Return kept nodes with dependencies adjusted to only reference other kept nodes
  return dag
    .filter(n => kept.has(n.nodeId))
    .map(n => ({
      ...n,
      dependencies: n.dependencies.filter(dep => kept.has(dep)),
    }));
}

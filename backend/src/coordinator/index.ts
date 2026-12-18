import type { DAGNode } from "../types/task";
import { topoSort, CycleDetectedError } from "./topoSort";
import { validateDAG, type DAGLimits, DAGTooLargeError } from "./dagValidator";
import { getConfig } from "../config";
import { createLogger } from "../utils/logger";

const log = createLogger({ module: "coordinator:decompose" });

/**
 * Deterministically decomposes a prompt into a DAG of agent nodes.
 * No external calls — pure heuristic for now.
 *
 * Validates the resulting DAG against:
 *  - Cycle detection (throws CycleDetectedError if cyclic)
 *  - Size limits (nodes, edges, depth; throws DAGTooLargeError if exceeded)
 */
export function decompose(taskId: string, prompt: string): DAGNode[] {
  const lower = prompt.toLowerCase();

  const nodes: DAGNode[] = [];

  const research: DAGNode = {
    nodeId: "node_research",
    type: "research",
    prompt: `Research background information for: ${prompt}`,
    description: `Research background information for: ${prompt}`,
    status: "pending",
    dependencies: [],
  };
  nodes.push(research);

  if (lower.includes("risk") || lower.includes("market") || lower.includes("financial")) {
    nodes.push({
      nodeId: "node_risk",
      type: "risk",
      prompt: "Analyse risks and regulatory landscape",
      description: "Analyse risks and regulatory landscape",
      status: "pending",
      dependencies: ["node_research"],
    });
  }

  if (lower.includes("code") || lower.includes("software") || lower.includes("implement")) {
    nodes.push({
      nodeId: "node_coding",
      type: "coding",
      prompt: "Implement required code components",
      description: "Implement required code components",
      status: "pending",
      dependencies: ["node_research"],
    });
  }

  if (lower.includes("design") || lower.includes("ui") || lower.includes("visual")) {
    nodes.push({
      nodeId: "node_design",
      type: "design",
      prompt: "Create design assets",
      description: "Create design assets",
      status: "pending",
      dependencies: ["node_research"],
    });
  }

  const deps = nodes.filter(n => n.nodeId !== "node_research").map(n => n.nodeId);
  nodes.push({
    nodeId: "node_report",
    type: "report",
    prompt: "Compile and format the final report",
    description: "Compile and format the final report",
    status: "pending",
    dependencies: deps.length ? deps : ["node_research"],
  });

  // Validate the DAG before returning
  try {
    topoSort(nodes);
  } catch (err) {
    if (err instanceof CycleDetectedError) {
      log.error(
        { taskId, cycleNodes: err.nodeIds },
        "Decomposition yielded cyclic DAG"
      );
      throw err;
    }
    throw err;
  }

  const config = getConfig();
  const limits: DAGLimits = {
    maxNodes: config.DAG_MAX_NODES,
    maxEdges: config.DAG_MAX_EDGES,
    maxDepth: config.DAG_MAX_DEPTH,
    trimMode: config.DAG_TRIM_MODE,
  };

  return validateDAG(nodes, limits);
}

// Re-export errors for convenience
export { CycleDetectedError } from './topoSort';
export { DAGTooLargeError, type DAGLimits } from './dagValidator';

import type { DAGNode } from "../src/types/task";
import { CycleDetectedError, topoSort } from "../src/coordinator/topoSort";

function node(nodeId: string, dependencies: string[] = []): DAGNode {
  return { nodeId, type: "test", status: "pending", prompt: nodeId, dependencies };
}

describe("topoSort", () => {
  it("orders a linear DAG", () => {
    expect(topoSort([node("step-c", ["step-b"]), node("step-a"), node("step-b", ["step-a"])]))
      .toEqual(["step-a", "step-b", "step-c"]);
  });

  it("orders wide fan-out ties by node ID", () => {
    expect(
      topoSort([
        node("worker-c", ["root"]),
        node("worker-a", ["root"]),
        node("root"),
        node("worker-b", ["root"]),
      ]),
    ).toEqual(["root", "worker-a", "worker-b", "worker-c"]);
  });

  it("orders a diamond DAG deterministically", () => {
    expect(
      topoSort([
        node("finish", ["left", "right"]),
        node("right", ["start"]),
        node("start"),
        node("left", ["start"]),
      ]),
    ).toEqual(["start", "left", "right", "finish"]);
  });

  it("throws CycleDetectedError naming only participating node IDs", () => {
    const nodes = [
      node("downstream", ["cycle-b"]),
      node("cycle-b", ["cycle-a"]),
      node("cycle-a", ["cycle-b"]),
    ];

    try {
      topoSort(nodes);
      throw new Error("Expected topoSort to reject the cycle");
    } catch (error) {
      expect(error).toBeInstanceOf(CycleDetectedError);
      expect((error as CycleDetectedError).nodeIds).toEqual(["cycle-a", "cycle-b"]);
      expect((error as Error).message).toContain("cycle-a, cycle-b");
    }
  });
});
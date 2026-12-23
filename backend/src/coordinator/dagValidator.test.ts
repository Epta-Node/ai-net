import { validateDAG, DAGTooLargeError, type DAGLimits } from './dagValidator';
import type { DAGNode } from '../types/task';

describe('DAG Validator', () => {
  const defaultLimits: DAGLimits = {
    maxNodes: 5,
    maxEdges: 6,
    maxDepth: 3,
    trimMode: false,
  };

  describe('node limits', () => {
    it('accepts DAGs exactly at the node limit', () => {
      const nodes: DAGNode[] = Array.from({ length: 5 }, (_, i) => ({
        nodeId: `node_${i}`,
        type: 'test',
        status: 'pending',
        dependencies: i > 0 ? [`node_${i - 1}`] : [],
      }));

      const result = validateDAG(nodes, defaultLimits);
      expect(result).toHaveLength(5);
    });

    it('rejects DAGs exceeding node limit in reject mode', () => {
      const nodes: DAGNode[] = Array.from({ length: 6 }, (_, i) => ({
        nodeId: `node_${i}`,
        type: 'test',
        status: 'pending',
        dependencies: i > 0 ? [`node_${i - 1}`] : [],
      }));

      expect(() => validateDAG(nodes, defaultLimits)).toThrow(DAGTooLargeError);
    });

    it('trims DAGs exceeding node limit in trim mode', () => {
      const nodes: DAGNode[] = Array.from({ length: 6 }, (_, i) => ({
        nodeId: `node_${i}`,
        type: 'test',
        status: 'pending',
        dependencies: i > 0 ? [`node_${i - 1}`] : [],
      }));

      const limits = { ...defaultLimits, trimMode: true };
      const result = validateDAG(nodes, limits);
      expect(result.length).toBeLessThanOrEqual(5);
    });
  });

  describe('edge limits', () => {
    it('accepts DAGs exactly at the edge limit', () => {
      const nodes: DAGNode[] = [
        { nodeId: 'node_0', type: 'test', status: 'pending', dependencies: [] },
        { nodeId: 'node_1', type: 'test', status: 'pending', dependencies: ['node_0'] },
        { nodeId: 'node_2', type: 'test', status: 'pending', dependencies: ['node_0', 'node_1'] },
      ];

      const result = validateDAG(nodes, defaultLimits);
      expect(result).toEqual(nodes);
    });

    it('rejects DAGs exceeding edge limit in reject mode', () => {
      const nodes: DAGNode[] = [
        { nodeId: 'node_0', type: 'test', status: 'pending', dependencies: [] },
        { nodeId: 'node_1', type: 'test', status: 'pending', dependencies: ['node_0'] },
        { nodeId: 'node_2', type: 'test', status: 'pending', dependencies: ['node_0', 'node_1'] },
        { nodeId: 'node_3', type: 'test', status: 'pending', dependencies: ['node_0', 'node_1', 'node_2'] },
      ];

      const limits = { ...defaultLimits, maxEdges: 2 };
      expect(() => validateDAG(nodes, limits)).toThrow(DAGTooLargeError);
    });
  });

  describe('depth limits', () => {
    it('accepts DAGs exactly at the depth limit', () => {
      const nodes: DAGNode[] = [
        { nodeId: 'node_0', type: 'test', status: 'pending', dependencies: [] },
        { nodeId: 'node_1', type: 'test', status: 'pending', dependencies: ['node_0'] },
        { nodeId: 'node_2', type: 'test', status: 'pending', dependencies: ['node_1'] },
      ];

      const limits = { ...defaultLimits, maxDepth: 3 };
      const result = validateDAG(nodes, limits);
      expect(result).toEqual(nodes);
    });

    it('rejects DAGs exceeding depth limit in reject mode', () => {
      const nodes: DAGNode[] = [
        { nodeId: 'node_0', type: 'test', status: 'pending', dependencies: [] },
        { nodeId: 'node_1', type: 'test', status: 'pending', dependencies: ['node_0'] },
        { nodeId: 'node_2', type: 'test', status: 'pending', dependencies: ['node_1'] },
        { nodeId: 'node_3', type: 'test', status: 'pending', dependencies: ['node_2'] },
      ];

      const limits = { ...defaultLimits, maxDepth: 2 };
      expect(() => validateDAG(nodes, limits)).toThrow(DAGTooLargeError);
    });
  });

  describe('empty DAGs', () => {
    it('accepts empty DAGs', () => {
      const result = validateDAG([], defaultLimits);
      expect(result).toEqual([]);
    });
  });
});

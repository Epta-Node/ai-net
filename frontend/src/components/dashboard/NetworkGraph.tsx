// src/components/dashboard/NetworkGraph.tsx (Issue #1022)
import { memo, useCallback, useMemo, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeMouseHandler,
  type NodeProps,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { AgentDetailModal } from '../agents/AgentDetailModal';
import { useNetworkGraph, type UseNetworkGraphOptions } from '../../hooks/useNetworkGraph';
import type {
  AgentNodeData,
  CoordinatorNodeData,
  NetworkGraphEdge,
  NetworkGraphNode,
  NetworkNodeData,
} from '../../services/networkGraph';
import type { AgentRecord } from '../../types/api';
import styles from './NetworkGraph.module.css';

const FIT_VIEW_OPTIONS = { padding: 0.2, duration: 300 };

const CenterHandles = () => (
  <>
    <Handle type="target" position={Position.Top} className={styles.handle} isConnectable={false} />
    <Handle
      type="source"
      position={Position.Bottom}
      className={styles.handle}
      isConnectable={false}
    />
  </>
);

const AgentNode = memo(function AgentNode({ id, data }: NodeProps<AgentNodeData>) {
  const { t } = useTranslation();
  const style = {
    width: data.size,
    height: data.size,
    '--node-color': data.color,
  } as CSSProperties;
  return (
    // A real button gives keyboard users the same "open details" action; the
    // click bubbles to reactflow, which calls the canvas' onNodeClick.
    <button
      type="button"
      className={styles.node}
      style={style}
      data-testid={`network-node-${id}`}
      data-size={data.size}
      data-active={String(data.active)}
      data-agent-type={data.agentType}
      aria-label={t('page.dashboard.networkGraph.nodeLabel', {
        name: data.label,
        capability: data.capability,
        load: data.load,
      })}
    >
      <CenterHandles />
      <span className={styles.nodeName}>{data.label}</span>
      <span className={styles.nodeCapability}>{data.capability}</span>
      <span className={styles.load} data-load={data.load} data-testid={`network-node-load-${id}`}>
        {data.load}
      </span>
    </button>
  );
});

const CoordinatorNode = memo(function CoordinatorNode({
  id,
  data,
}: NodeProps<CoordinatorNodeData>) {
  const { t } = useTranslation();
  return (
    <div
      className={`${styles.node} ${styles.coordinator}`}
      style={{ width: data.size, height: data.size }}
      data-testid={`network-node-${id}`}
    >
      <CenterHandles />
      <span className={styles.nodeName}>{t('page.dashboard.networkGraph.coordinator')}</span>
      <span className={styles.load} data-load={data.load}>
        {data.load}
      </span>
    </div>
  );
});

// Module scope: a new object per render would make reactflow re-mount nodes.
const NODE_TYPES = { agent: AgentNode, coordinator: CoordinatorNode };

function toFlowNodes(nodes: NetworkGraphNode[]): Node<NetworkNodeData>[] {
  return nodes.map((n) => ({
    ...n,
    draggable: false,
    connectable: false,
    selectable: n.type === 'agent',
  }));
}

function toFlowEdges(edges: NetworkGraphEdge[]): Edge[] {
  return edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    animated: e.animated,
    className: e.running ? styles.edgeRunning : styles.edgeDone,
    style: e.running ? { strokeDasharray: '6 4' } : undefined,
    data: { running: e.running },
  }));
}

const miniMapColor = (node: Node<NetworkNodeData>) =>
  node.data.kind === 'agent' ? node.data.color : '#38bdf8';

interface CanvasProps {
  nodes: NetworkGraphNode[];
  edges: NetworkGraphEdge[];
  onSelectAgent: (agent: AgentRecord) => void;
}

function NetworkCanvas({ nodes, edges, onSelectAgent }: CanvasProps) {
  const { t } = useTranslation();
  const { fitView } = useReactFlow();
  const flowNodes = useMemo(() => toFlowNodes(nodes), [nodes]);
  const flowEdges = useMemo(() => toFlowEdges(edges), [edges]);

  const onNodeClick = useCallback<NodeMouseHandler>(
    (_event, node) => {
      const data = node.data as NetworkNodeData;
      if (data.kind === 'agent') onSelectAgent(data.agent);
    },
    [onSelectAgent]
  );

  return (
    <ReactFlow
      nodes={flowNodes}
      edges={flowEdges}
      nodeTypes={NODE_TYPES}
      onNodeClick={onNodeClick}
      fitView
      fitViewOptions={FIT_VIEW_OPTIONS}
      minZoom={0.2}
      maxZoom={2.5}
      nodesDraggable={false}
      nodesConnectable={false}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
      <Controls
        showInteractive={false}
        position="bottom-left"
        data-testid="network-graph-controls"
      />
      <MiniMap
        position="bottom-right"
        pannable
        zoomable
        nodeColor={miniMapColor}
        data-testid="network-graph-minimap"
      />
      <Panel position="top-right">
        <button
          type="button"
          className={styles.button}
          onClick={() => void fitView(FIT_VIEW_OPTIONS)}
          data-testid="network-graph-fit-view"
        >
          {t('page.dashboard.networkGraph.fitView')}
        </button>
      </Panel>
    </ReactFlow>
  );
}

export type NetworkGraphProps = UseNetworkGraphOptions;

/**
 * Live topology of the agent network (Issue #1022): one node per registered
 * agent around the Coordinator, sized by reputation and colored by type, with
 * animated edges for in-flight dispatches. Clicking an agent opens its details.
 */
export function NetworkGraph(props: NetworkGraphProps) {
  const { t } = useTranslation();
  const { agents, nodes, edges, loading, error, status, reload } = useNetworkGraph(props);
  const [selected, setSelected] = useState<AgentRecord | null>(null);
  const closeModal = useCallback(() => setSelected(null), []);

  let body: ReactNode;
  if (error) {
    body = (
      <div className={styles.message} role="alert">
        <span>{t('page.dashboard.networkGraph.error')}</span>
        <button type="button" className={styles.button} onClick={reload}>
          {t('page.dashboard.networkGraph.retry')}
        </button>
      </div>
    );
  } else if (loading) {
    body = (
      <div className={styles.message} role="status">
        {t('page.dashboard.networkGraph.loading')}
      </div>
    );
  } else if (agents.length === 0) {
    body = <div className={styles.message}>{t('page.dashboard.networkGraph.empty')}</div>;
  } else {
    body = (
      <div className={styles.canvas} data-testid="network-graph-canvas">
        <ReactFlowProvider>
          <NetworkCanvas nodes={nodes} edges={edges} onSelectAgent={setSelected} />
        </ReactFlowProvider>
      </div>
    );
  }

  return (
    <section
      className={styles.panel}
      aria-labelledby="network-graph-title"
      data-testid="network-graph"
    >
      <header className={styles.header}>
        <h2 id="network-graph-title" className={styles.title}>
          {t('page.dashboard.networkGraph.title')}
        </h2>
        <span className={styles.stream} data-status={status} data-testid="network-graph-status">
          <span className={styles.streamDot} aria-hidden="true" />
          {t(`page.dashboard.networkGraph.status.${status}`)}
        </span>
      </header>
      {body}
      <AgentDetailModal agent={selected} onClose={closeModal} />
    </section>
  );
}

export default NetworkGraph;

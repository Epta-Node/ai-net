import type { AgentReputation } from '../types/agent';
import { getAgentReputation } from '../services/api';
import { useFetch } from './useFetch';

export function useAgentReputation(agentId: string) {
  const { data, error, loading } = useFetch<AgentReputation>(
    (signal) => getAgentReputation(agentId, signal),
    [agentId]
  );

  return { data, loading, error: error ? (error.message ?? 'Failed to fetch reputation data') : null };
}

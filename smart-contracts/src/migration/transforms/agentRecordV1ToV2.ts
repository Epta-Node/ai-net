import { MigrationTransform } from "../types";

export interface AgentRecordV1 {
  id: string;
  name: string;
  capability: string;
  priceXLM: number;
  stellarAddress: string;
  endpoint?: string;
  reputationScore?: number;
}

export interface AgentRecordV2 extends AgentRecordV1 {
  schemaVersion: 2;
  successRate: number;
}

function isAgentRecordV2(entry: unknown): boolean {
  return (
    typeof entry === "object" &&
    entry !== null &&
    (entry as AgentRecordV2).schemaVersion === 2 &&
    typeof (entry as AgentRecordV2).successRate === "number"
  );
}

export const agentRecordV1ToV2: MigrationTransform<AgentRecordV1, AgentRecordV2> = {
  id: "agent-record-v1-to-v2",
  up(oldEntry: AgentRecordV1): AgentRecordV2 {
    return {
      ...oldEntry,
      schemaVersion: 2,
      successRate:
        typeof oldEntry.reputationScore === "number" ? oldEntry.reputationScore : 1,
    };
  },
  down(newEntry: AgentRecordV2): AgentRecordV1 {
    return {
      id: newEntry.id,
      name: newEntry.name,
      capability: newEntry.capability,
      priceXLM: newEntry.priceXLM,
      stellarAddress: newEntry.stellarAddress,
      ...(newEntry.endpoint === undefined ? {} : { endpoint: newEntry.endpoint }),
      ...(newEntry.reputationScore === undefined
        ? {}
        : { reputationScore: newEntry.reputationScore }),
    };
  },
  isNew: isAgentRecordV2,
  validate(entry: AgentRecordV2): boolean {
    return (
      isAgentRecordV2(entry) &&
      typeof entry.id === "string" &&
      typeof entry.stellarAddress === "string" &&
      entry.successRate >= 0 &&
      entry.successRate <= 1
    );
  },
};

// GENERATED FILE - run `npm run events:codegen`. Do not hand-edit.

export interface AgentRegisteredV1 {
  agent_id: string;
  owner: string;
  capability: string;
  price_stroops: string;
  metadata?: Record<string, string>;
}

export interface PaymentLockedV1 {
  task_id: string;
  payer: string;
  amount_stroops: string;
  asset?: string;
}

export type ContractEventPayload = AgentRegisteredV1 | PaymentLockedV1;

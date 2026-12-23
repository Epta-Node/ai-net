/**
 * TypeScript client for the payment-splitter Soroban contract.
 *
 * Mirrors `contracts/payment-splitter/src/lib.rs`.
 */

export interface AssembledTransaction<T> {
  signAndSend(): Promise<T>;
  simulate(): Promise<T>;
}

export interface RecipientShare {
  agent: string;
  weight_bps: number;
  amount: bigint;
  paid: boolean;
}

export interface SplitRecord {
  task_id: number;
  coordinator: string;
  token: string;
  total_amount: bigint;
  recipients: RecipientShare[];
  completed: boolean;
  released: boolean;
  refunded: boolean;
}

export interface PaymentSplitterContractClient {
  create_split(args: {
    task_id: number;
    coordinator: string;
    token: string;
    recipients: Array<{ agent: string; weight_bps: number }>;
    total_amount: bigint;
  }): AssembledTransaction<void>;

  mark_completed(args: { task_id: number }): AssembledTransaction<void>;

  release_split(args: { task_id: number }): AssembledTransaction<void>;

  refund_split(args: { task_id: number; reason: string }): AssembledTransaction<void>;

  get_split(args: { task_id: number }): AssembledTransaction<SplitRecord | null>;
}

/**
 * Parses a raw contract SplitRecord (as returned by Soroban bindings) into
 * a typed SplitRecord. Handles both snake_case and camelCase shapes.
 */
export function parseSplitRecord(raw: any): SplitRecord {
  if (!raw) throw new Error('SplitRecord is empty');
  const recipientsRaw = raw.recipients ?? [];
  return {
    task_id: Number(raw.task_id ?? raw.taskId),
    coordinator: String(raw.coordinator),
    token: String(raw.token),
    total_amount: BigInt(raw.total_amount ?? raw.totalAmount ?? 0),
    recipients: (recipientsRaw as any[]).map((r: any) => ({
      agent: String(r.agent ?? r.address),
      weight_bps: Number(r.weight_bps ?? r.weightBps ?? 0),
      amount: BigInt(r.amount ?? 0),
      paid: Boolean(r.paid),
    })),
    completed: Boolean(raw.completed),
    released: Boolean(raw.released),
    refunded: Boolean(raw.refunded),
  };
}

export class PaymentSplitterSDK {
  constructor(private readonly client: PaymentSplitterContractClient) {}

  /** Create a split; weights must sum to 10000 bps. */
  async createSplit(args: {
    taskId: number;
    coordinator: string;
    token: string;
    recipients: Array<{ agent: string; weightBps: number }>;
    totalAmount: bigint;
  }): Promise<void> {
    return this.client
      .create_split({
        task_id: args.taskId,
        coordinator: args.coordinator,
        token: args.token,
        recipients: args.recipients.map((r) => ({ agent: r.agent, weight_bps: r.weightBps })),
        total_amount: args.totalAmount,
      })
      .signAndSend();
  }

  async markCompleted(taskId: number): Promise<void> {
    return this.client.mark_completed({ task_id: taskId }).signAndSend();
  }

  async releaseSplit(taskId: number): Promise<void> {
    return this.client.release_split({ task_id: taskId }).signAndSend();
  }

  async refundSplit(taskId: number, reason: string): Promise<void> {
    return this.client.refund_split({ task_id: taskId, reason }).signAndSend();
  }

  async getSplit(taskId: number): Promise<SplitRecord | null> {
    const raw = await this.client.get_split({ task_id: taskId }).simulate();
    if (!raw) return null;
    return parseSplitRecord(raw);
  }
}

export enum PaymentSplitterError {
  AlreadyExists = 1,
  NotFound = 2,
  WeightsMustSum10000 = 3,
  PartiallyReleased = 4,
  NotCompleted = 5,
  AlreadyReleased = 6,
  InvalidAmount = 7,
}

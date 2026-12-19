export class PaymentAlreadyReleasedError extends Error {
  constructor(taskId: string, nodeId: string) {
    super(`Payment for task=${taskId} node=${nodeId} is already released`);
    this.name = "PaymentAlreadyReleasedError";
  }
}

export class HorizonUnavailableError extends Error {
  constructor(attempts: number) {
    super(`Horizon unavailable after ${attempts} attempts`);
    this.name = "HorizonUnavailableError";
  }
}

export class InvalidAmountError extends Error {
  constructor() {
    super("Amount must be a non-negative decimal with at most 7 fractional digits");
    this.name = "InvalidAmountError";
  }
}

const STROOPS_PER_XLM = 10_000_000n;

/** Convert an exact, non-negative XLM decimal string to stroops. */
export function toStroops(xlm: string): bigint {
  if (typeof xlm !== "string") throw new InvalidAmountError();
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(xlm);
  if (!match) throw new InvalidAmountError();

  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? "").padEnd(7, "0") || "0");
  return whole * STROOPS_PER_XLM + fraction;
}

/** Convert a non-negative stroop count to a fixed-precision XLM string. */
export function toXLM(stroops: bigint): string {
  if (typeof stroops !== "bigint" || stroops < 0n) throw new InvalidAmountError();
  const whole = stroops / STROOPS_PER_XLM;
  const frac = stroops % STROOPS_PER_XLM;
  return `${whole}.${frac.toString().padStart(7, "0")}`;
}

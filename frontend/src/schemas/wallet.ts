import { z } from "zod";
import { Keypair } from "@stellar/stellar-sdk";

export function isValidStellarAddress(address: string): boolean {
  try {
    Keypair.fromPublicKey(address);
    return true;
  } catch {
    return false;
  }
}

export const walletTransferSchema = z.object({
  destination: z
    .string()
    .trim()
    .min(1, "Destination address is required")
    .refine(isValidStellarAddress, "Invalid Stellar address"),
  amount: z.preprocess((value) => {
    if (typeof value === "string") {
      return Number(value);
    }
    return value;
  }, z.number().positive("Amount must be a positive number")),
  memoType: z.enum(["text", "id"]).default("text"),
  memo: z.string().optional(),
}).superRefine(({ memoType, memo }, context) => {
  if (!memo) return;
  if (memoType === "id" && !/^\d+$/.test(memo)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["memo"], message: "Memo ID must contain only digits" });
  }
  if (memoType === "id" && memo.length > 19) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["memo"], message: "Memo ID is too large" });
  }
  if (memoType === "text" && new TextEncoder().encode(memo).length > 28) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["memo"], message: "Memo must be 28 bytes or less" });
  }
});

export function walletTransferSchemaWithBalance(
  balance: number,
  message: string,
) {
  return walletTransferSchema.superRefine(({ amount }, context) => {
    if (Number.isFinite(balance) && amount > balance) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["amount"],
        message,
      });
    }
  });
}

export type WalletTransferValues = z.infer<typeof walletTransferSchema>;

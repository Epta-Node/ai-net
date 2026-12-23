import { z } from "zod";
import { stellarPublicKeySchema } from "./common";

/** Body of `POST /api/webhooks` (registration of a delivery target). */
export const webhookRegistrationSchema = z.object({
  url: z.string().url("Must be a valid URL"),
  events: z
    .array(z.string().trim().min(1))
    .min(1, "At least one event is required")
    .max(50, "At most 50 events are allowed"),
  secret: z.string().min(16, "Secret must be at least 16 characters").optional(),
  walletPublicKey: stellarPublicKeySchema.optional(),
  enabled: z.boolean().optional().default(true),
});

export type WebhookRegistrationInput = z.infer<typeof webhookRegistrationSchema>;

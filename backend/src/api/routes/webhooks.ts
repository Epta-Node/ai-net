import { Router, Request, Response } from "express";
import { validate } from "../middleware/validate";
import {
  webhookRegistrationSchema,
  type WebhookRegistrationInput,
} from "../../schemas";

/** Minimal webhook registration API; delivery is handled by webhookDelivery. */
export function createWebhooksRouter(): Router {
  const router = Router();
  const registrations: WebhookRegistrationInput[] = [];

  router.post("/", validate(webhookRegistrationSchema), (req: Request, res: Response) => {
    const registration = req.body as WebhookRegistrationInput;
    registrations.push(registration);
    res.status(201).json({ success: true, webhook: registration });
  });

  router.get("/", (_req: Request, res: Response) => {
    res.json({ webhooks: registrations });
  });

  return router;
}

export default createWebhooksRouter;

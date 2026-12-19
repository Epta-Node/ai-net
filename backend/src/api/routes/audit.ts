/**
 * Audit routes — Issue #1004
 *
 * GET /api/admin/audit/verify — verifies the SHA-256 hash chain is intact.
 * Operator-only: guarded by adminAuthMiddleware (#559), which fails closed
 * with 503 when ADMIN_API_KEY is unset.
 */
import { Router, Request, Response } from "express";
import { getAuditLogger } from "../../utils/auditLogger";
import { adminAuthMiddleware } from "../middleware/auth";

export const auditRouter = Router();

auditRouter.use(adminAuthMiddleware);

/**
 * @openapi
 * /api/admin/audit/verify:
 *   get:
 *     summary: Verify the tamper-evident audit log hash chain
 *     tags: [Admin, Audit]
 *     security:
 *       - adminApiKey: []
 *     responses:
 *       200:
 *         description: Chain is intact
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 valid:
 *                   type: boolean
 *       409:
 *         description: Chain is broken — tamper detected
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 valid:
 *                   type: boolean
 *                 firstBreak:
 *                   type: integer
 */
auditRouter.get("/verify", (_req: Request, res: Response) => {
  const result = getAuditLogger().verifyChain();
  const statusCode = result.valid ? 200 : 409;
  res.status(statusCode).json(result);
});

import type { Request, Response, NextFunction } from "express";
import { getConfig } from "../../config";

/**
 * Security headers middleware.
 *
 * Applies standard security headers to all responses:
 * - Strict-Transport-Security (HSTS): force HTTPS connections
 * - X-Content-Type-Options: prevent MIME type sniffing
 * - X-Frame-Options: prevent clickjacking
 * - Referrer-Policy: control referrer information leakage
 */
export function securityHeadersMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const config = getConfig();

  if (config.NODE_ENV === "production") {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains; preload"
    );
  }

  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");

  next();
}

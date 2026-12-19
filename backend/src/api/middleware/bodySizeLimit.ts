import type { Request, Response, NextFunction } from "express";
import express from "express";

/**
 * Configuration for per-route body size limits.
 */
export interface BodySizeLimitConfig {
  default?: string;
  taskPrompt?: string;
  auth?: string;
}

/**
 * Creates a middleware factory for per-route body size limits.
 *
 * Returns Express JSON parsers with configurable limits:
 * - Default: 1MB
 * - Task prompt routes: 2MB (legitimate large reports)
 * - Auth routes: 64KB (small auth payloads)
 *
 * When a request body exceeds the limit, Express returns 413 Payload Too Large.
 */
export function createBodySizeLimitMiddleware(config: BodySizeLimitConfig = {}) {
  return {
    default: express.json({ limit: config.default ?? "1mb" }),
    taskPrompt: express.json({ limit: config.taskPrompt ?? "2mb" }),
    auth: express.json({ limit: config.auth ?? "64kb" }),
  };
}

/**
 * Validation middleware to ensure request body size is within limit.
 * Returns 413 Payload Too Large if the limit is exceeded.
 */
export function validateBodySize(limit: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const contentLength = req.headers["content-length"];
    if (!contentLength) {
      next();
      return;
    }

    const bytes = parseInt(contentLength, 10);
    const limitBytes = parseLimitToBytes(limit);

    if (bytes > limitBytes) {
      res.status(413).json({
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: `Request body exceeds maximum size of ${limit}`,
        },
      });
      return;
    }

    next();
  };
}

export function parseLimitToBytes(limit: string): number {
  const match = limit.match(/^(\d+)(kb|mb|gb)?$/i);
  if (!match) return 1048576; // Default 1MB

  const value = parseInt(match[1], 10);
  const unit = (match[2] ?? "b").toLowerCase();

  switch (unit) {
    case "kb":
      return value * 1024;
    case "mb":
      return value * 1024 * 1024;
    case "gb":
      return value * 1024 * 1024 * 1024;
    default:
      return value;
  }
}

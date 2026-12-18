import { createHmac, timingSafeEqual } from "crypto";
import { getConfig } from "../config";

export interface CursorPayload {
  createdAt: string;
  id: string;
}

export interface CursorPage<T> {
  items: T[];
  nextCursor?: string;
}

const CURSOR_PREFIX = "ai-net:pagination:v1:";
const MAX_CURSOR_LENGTH = 2_048;

function signatureFor(encodedPayload: string): Buffer {
  const secret = getConfig().AUTH_JWT_SECRET;
  return createHmac("sha256", secret).update(CURSOR_PREFIX).update(encodedPayload).digest();
}

/** Encode a stable keyset position as base64url JSON protected by an HMAC. */
export function encodeCursor(payload: CursorPayload): string {
  if (!payload || typeof payload.id !== "string" || !payload.id ||
      typeof payload.createdAt !== "string" || !payload.createdAt) {
    throw new TypeError("Cursor requires non-empty id and createdAt values");
  }
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = signatureFor(encodedPayload).toString("base64url");
  return `${encodedPayload}.${signature}`;
}

/** Decode and verify a cursor, returning null for malformed or tampered tokens. */
export function decodeCursor(token: string): CursorPayload | null {
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_CURSOR_LENGTH) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  try {
    const provided = Buffer.from(parts[1], "base64url");
    const expected = signatureFor(parts[0]);
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;

    const parsed: unknown = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const payload = parsed as Partial<CursorPayload>;
    if (typeof payload.id !== "string" || !payload.id ||
        typeof payload.createdAt !== "string" || !payload.createdAt) return null;
    return { id: payload.id, createdAt: payload.createdAt };
  } catch {
    return null;
  }
}

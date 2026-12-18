/** Compatibility exports for database code; signing lives in the utility layer. */
export { decodeCursor, encodeCursor, type CursorPayload as TaskCursorPayload } from "../utils/cursor";

/** Generic paginated page returned by all cursor-based list methods. */
export interface CursorPage<T> {
  items: T[];
  /** Opaque cursor for the next page. Absent when this is the last page. */
  nextCursor?: string;
}

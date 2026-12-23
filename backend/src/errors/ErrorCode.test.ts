import { ErrorCode, HTTP_STATUS_FOR_CODE, DEFAULT_MESSAGE_FOR_CODE } from "./ErrorCode";

describe("ErrorCode mapping exhaustiveness", () => {
  it("all error codes have an HTTP status mapping", () => {
    const codes = Object.values(ErrorCode);
    const unmappedCodes = codes.filter((code) => !(code in HTTP_STATUS_FOR_CODE));
    expect(unmappedCodes).toHaveLength(
      0,
      `Missing HTTP status mappings for: ${unmappedCodes.join(", ")}`
    );
  });

  it("all error codes have a default message", () => {
    const codes = Object.values(ErrorCode);
    const missingMessages = codes.filter((code) => !(code in DEFAULT_MESSAGE_FOR_CODE));
    expect(missingMessages).toHaveLength(
      0,
      `Missing default messages for: ${missingMessages.join(", ")}`
    );
  });

  it("HTTP status codes are valid HTTP statuses", () => {
    const statusCodes = Object.values(HTTP_STATUS_FOR_CODE);
    const validStatuses = new Set([
      400, 401, 402, 403, 404, 409, 413, 429, 500, 502, 503, 504,
    ]);
    const invalidStatuses = statusCodes.filter((s) => !validStatuses.has(s));
    expect(invalidStatuses).toHaveLength(0, `Invalid HTTP statuses: ${invalidStatuses.join(", ")}`);
  });

  it("error codes are properly paired with their status classes", () => {
    expect(HTTP_STATUS_FOR_CODE[ErrorCode.VALIDATION_ERROR]).toBe(400);
    expect(HTTP_STATUS_FOR_CODE[ErrorCode.UNAUTHORIZED]).toBe(401);
    expect(HTTP_STATUS_FOR_CODE[ErrorCode.FORBIDDEN]).toBe(403);
    expect(HTTP_STATUS_FOR_CODE[ErrorCode.NOT_FOUND]).toBe(404);
    expect(HTTP_STATUS_FOR_CODE[ErrorCode.CONFLICT]).toBe(409);
    expect(HTTP_STATUS_FOR_CODE[ErrorCode.RATE_LIMITED]).toBe(429);
    expect(HTTP_STATUS_FOR_CODE[ErrorCode.INTERNAL_ERROR]).toBe(500);
  });
});

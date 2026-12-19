import { createBodySizeLimitMiddleware, validateBodySize, parseLimitToBytes } from "./bodySizeLimit";

describe("createBodySizeLimitMiddleware", () => {
  it("creates middleware with default limits", () => {
    const middleware = createBodySizeLimitMiddleware();
    expect(middleware.default).toBeDefined();
    expect(middleware.taskPrompt).toBeDefined();
    expect(middleware.auth).toBeDefined();
  });

  it("allows custom limits", () => {
    const middleware = createBodySizeLimitMiddleware({
      default: "2mb",
      taskPrompt: "5mb",
      auth: "32kb",
    });
    expect(middleware).toBeDefined();
  });
});

describe("validateBodySize", () => {
  let req: any;
  let res: any;
  let next: jest.Mock;

  beforeEach(() => {
    req = { headers: {} };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    next = jest.fn();
  });

  it("allows requests under the limit", () => {
    req.headers["content-length"] = "512"; // 512 bytes
    const middleware = validateBodySize("1mb");
    middleware(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it("rejects requests exceeding the limit", () => {
    req.headers["content-length"] = "2000000"; // 2MB
    const middleware = validateBodySize("1mb");
    middleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "PAYLOAD_TOO_LARGE",
        }),
      })
    );
    expect(next).not.toHaveBeenCalled();
  });

  it("allows requests without content-length header", () => {
    // No content-length header
    const middleware = validateBodySize("1mb");
    middleware(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it("handles exact limit boundary", () => {
    req.headers["content-length"] = "1048576"; // exactly 1MB
    const middleware = validateBodySize("1mb");
    middleware(req, res, next);
    expect(next).toHaveBeenCalled();
  });
});

describe("parseLimitToBytes", () => {
  it("parses KB limits", () => {
    expect(parseLimitToBytes("64kb")).toBe(65536);
  });

  it("parses MB limits", () => {
    expect(parseLimitToBytes("1mb")).toBe(1048576);
    expect(parseLimitToBytes("2mb")).toBe(2097152);
  });

  it("parses GB limits", () => {
    expect(parseLimitToBytes("1gb")).toBe(1073741824);
  });

  it("handles case-insensitive units", () => {
    expect(parseLimitToBytes("1MB")).toBe(1048576);
    expect(parseLimitToBytes("1Mb")).toBe(1048576);
  });

  it("defaults to 1MB for invalid formats", () => {
    expect(parseLimitToBytes("invalid")).toBe(1048576);
  });
});

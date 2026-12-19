import { Request, Response, NextFunction } from "express";
import { securityHeadersMiddleware } from "./securityHeaders";

describe("securityHeadersMiddleware", () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;
  let setHeaderSpy: jest.Mock;

  beforeEach(() => {
    setHeaderSpy = jest.fn();
    req = {};
    res = {
      setHeader: setHeaderSpy,
    };
    next = jest.fn();
  });

  it("sets X-Content-Type-Options header", () => {
    securityHeadersMiddleware(req as Request, res as Response, next);
    expect(setHeaderSpy).toHaveBeenCalledWith("X-Content-Type-Options", "nosniff");
  });

  it("sets X-Frame-Options header", () => {
    securityHeadersMiddleware(req as Request, res as Response, next);
    expect(setHeaderSpy).toHaveBeenCalledWith("X-Frame-Options", "DENY");
  });

  it("sets Referrer-Policy header", () => {
    securityHeadersMiddleware(req as Request, res as Response, next);
    expect(setHeaderSpy).toHaveBeenCalledWith("Referrer-Policy", "no-referrer");
  });

  it("sets HSTS header in production", () => {
    process.env.NODE_ENV = "production";
    securityHeadersMiddleware(req as Request, res as Response, next);
    expect(setHeaderSpy).toHaveBeenCalledWith(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains; preload"
    );
  });

  it("does not set HSTS header in development", () => {
    process.env.NODE_ENV = "development";
    securityHeadersMiddleware(req as Request, res as Response, next);
    expect(setHeaderSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("Strict-Transport-Security"),
      expect.anything()
    );
  });

  it("calls next middleware", () => {
    securityHeadersMiddleware(req as Request, res as Response, next);
    expect(next).toHaveBeenCalled();
  });
});

/**
 * Aggregated startup env validation.
 */
import {
  formatEnvReport,
  validateEnv,
  type EnvValidationReport,
} from "../src/config/validateEnv";

const VALID_SECRET = "ai-net-test-jwt-secret-0123456789abcdef";

describe("validateEnv()", () => {
  it("reports two missing variables in a single pass", () => {
    const report: EnvValidationReport = validateEnv({
      NODE_ENV: "production",
      ALLOWED_ORIGINS: "https://example.com",
    } satisfies NodeJS.ProcessEnv);

    expect(report.ok).toBe(false);
    expect(report.errors.some((error) => error.startsWith("VENICE_API_KEY:"))).toBe(true);
    expect(report.errors.some((error) => error.startsWith("AUTH_JWT_SECRET:"))).toBe(true);

    const table = formatEnvReport(report);
    expect(table).toContain("VENICE_API_KEY");
    expect(table).toContain("AUTH_JWT_SECRET");
    expect(table).toContain("missing");
    expect(table).toContain("| Variable");
  });

  it("classifies a malformed value as invalid with source .env", () => {
    const report = validateEnv({
      NODE_ENV: "test",
      PORT: "not-a-number",
    });
    const row = report.variables.find((variable) => variable.name === "PORT");

    expect(row?.status).toBe("invalid");
    expect(row?.source).toBe(".env");
  });

  it("labels runtime/test defaults as source default", () => {
    const report = validateEnv({ NODE_ENV: "test" });
    const row = report.variables.find((variable) => variable.name === "VENICE_API_KEY");

    expect(row?.status).toBe("ok");
    expect(row?.source).toBe("default");
  });

  it("emits no output at all for a valid configuration", () => {
    const report = validateEnv({ NODE_ENV: "test" });
    expect(report.ok).toBe(true);
    expect(formatEnvReport(report)).toBe("");
  });

  it("treats deprecated aliases as non-fatal warnings", () => {
    const report = validateEnv({
      NODE_ENV: "test",
      STELLAR_HORIZON: "https://horizon-testnet.stellar.org",
    });

    expect(report.ok).toBe(true);
    expect(report.warnings.join(" ")).toContain("STELLAR_HORIZON");
    expect(report.warnings.join(" ")).toContain("STELLAR_HORIZON_URL");
    expect(formatEnvReport(report)).toContain("Non-fatal warnings");
  });

  it("accepts a fully specified production environment silently", () => {
    const report = validateEnv({
      NODE_ENV: "production",
      VENICE_API_KEY: "real-venice-key",
      AUTH_JWT_SECRET: VALID_SECRET,
      ALLOWED_ORIGINS: "https://example.com",
    });

    expect(report.ok).toBe(true);
    expect(formatEnvReport(report)).toBe("");
  });
});

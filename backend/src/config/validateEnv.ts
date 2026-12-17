/**
 * Aggregated environment validation (startup report).
 *
 * `loadConfig()` fails fast on the first Zod issue, which leaves operators
 * fixing one variable at a time. `validateEnv()` walks the whole schema,
 * collects *every* failure, and renders a small table with the variable name,
 * its status and where its value came from. It is deliberately side-effect
 * free: the caller decides whether to print the report and exit.
 *
 * This module never reads `process.env` itself — the entry point / script
 * passes the environment in, keeping all raw env access in `config/index.ts`.
 */

import { z } from "zod";
import { envSchema, withRuntimeDefaults } from "./index";

export type EnvValueStatus = "ok" | "missing" | "invalid";
export type EnvValueSource = ".env" | "default" | "-";

export interface EnvVarReport {
  name: string;
  status: EnvValueStatus;
  source: EnvValueSource;
  /** Redacted value for diagnostics; absent for missing values. */
  value?: string;
  /** First validation message, when the value was rejected. */
  detail?: string;
}

export interface EnvValidationReport {
  ok: boolean;
  variables: EnvVarReport[];
  /** Deprecated variables that are still set (never fatal). */
  warnings: string[];
  /** One entry per failed variable, for machine consumers. */
  errors: string[];
}

/** Legacy aliases still honoured by `withRuntimeDefaults()`. */
export const DEPRECATED_ENV_VARS: Readonly<Record<string, string>> = {
  DB_PATH: "DATABASE_URL",
  STELLAR_HORIZON: "STELLAR_HORIZON_URL",
};

const SENSITIVE_KEY = /secret|token|api[_-]?key|password|authorization|cookie|private[_-]?key/i;

function displayValue(name: string, value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (value === "") return "(empty)";
  return SENSITIVE_KEY.test(name) ? "[redacted]" : value;
}

/**
 * A schema field can be left out when it has a default or is optional. Zod
 * exposes that through `safeParse(undefined)`, so no hand-maintained list of
 * "optional" keys is needed here.
 */
function canBeAbsent(field: z.ZodTypeAny): boolean {
  return field.safeParse(undefined).success;
}

/**
 * Validate an entire environment without throwing.
 *
 * @param env the environment to validate (callers pass `process.env`)
 */
export function validateEnv(env: NodeJS.ProcessEnv): EnvValidationReport {
  const resolved = withRuntimeDefaults(env);
  const result = envSchema.safeParse(resolved);

  const issues = new Map<string, string[]>();
  const addIssue = (name: string, message: string): void => {
    const list = issues.get(name) ?? [];
    list.push(message);
    issues.set(name, list);
  };

  if (!result.success) {
    for (const issue of result.error.issues) {
      const name = String(issue.path[0] ?? "ENV");
      addIssue(name, issue.message);
    }
  }

  // Mirror the fail-closed checks in `loadConfig()` so the report catches the
  // same problems before the config module throws.
  const nodeEnv = resolved.NODE_ENV;
  if (nodeEnv === "production" && !env.AUTH_JWT_SECRET) {
    addIssue("AUTH_JWT_SECRET", "AUTH_JWT_SECRET is required in production");
  }
  const origins = String(resolved.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const wildcard = origins.find((origin) => origin.includes("*") || origin === "null");
  if (wildcard) {
    addIssue(
      "ALLOWED_ORIGINS",
      `ALLOWED_ORIGINS entry "${wildcard}" is not allowed (no wildcards, no "null")`,
    );
  }
  if (nodeEnv === "production" && (!env.ALLOWED_ORIGINS?.trim() || origins.length === 0)) {
    addIssue("ALLOWED_ORIGINS", "ALLOWED_ORIGINS is required in production");
  }

  const variables: EnvVarReport[] = [];
  const errors: string[] = [];

  for (const [name, field] of Object.entries(envSchema.shape)) {
    const explicit = env[name];
    const hasExplicitValue = explicit !== undefined && explicit !== "";
    const fieldIssues = issues.get(name);
    const detail = fieldIssues?.[0];

    let status: EnvValueStatus = "ok";
    let source: EnvValueSource = "default";

    if (hasExplicitValue) {
      source = ".env";
      if (fieldIssues) status = "invalid";
    } else {
      // A runtime default (e.g. NODE_ENV=test fallbacks) is as usable as a
      // schema default — it just comes from `withRuntimeDefaults()` instead.
      const resolvedValue = resolved[name];
      const hasRuntimeValue = resolvedValue !== undefined && resolvedValue !== "";
      if (!hasRuntimeValue && (!canBeAbsent(field) || fieldIssues)) {
        status = "missing";
        source = "-";
      }
    }

    const value = hasExplicitValue ? displayValue(name, explicit) : displayValue(name, resolved[name]);
    variables.push({ name, status, source, ...(value ? { value } : {}), ...(detail ? { detail } : {}) });
    if (status !== "ok") {
      errors.push(`${name}: ${detail ?? "required value is missing"}`);
    }
  }

  const warnings: string[] = [];
  for (const [legacy, replacement] of Object.entries(DEPRECATED_ENV_VARS)) {
    if (env[legacy] !== undefined && env[legacy] !== "") {
      warnings.push(`${legacy} is deprecated — use ${replacement} instead`);
    }
  }

  return { ok: errors.length === 0, variables, warnings, errors };
}

export interface EnvReportOptions {
  /** Include `ok` rows as well; default prints only problems. */
  includeOk?: boolean;
}

/**
 * Render the report as a readable table. Returns an empty string for a valid
 * configuration so a healthy startup produces no output noise.
 */
export function formatEnvReport(report: EnvValidationReport, options: EnvReportOptions = {}): string {
  const rows = report.variables.filter((row) => options.includeOk || row.status !== "ok");
  if (rows.length === 0 && report.warnings.length === 0) return "";

  const lines: string[] = [];
  if (rows.length > 0) {
    lines.push(
      report.ok
        ? "Environment variables:"
        : `Environment configuration has ${report.errors.length} problem(s):`,
    );
    lines.push(
      `| ${"Variable".padEnd(38)} | ${"Status".padEnd(7)} | ${"Source".padEnd(7)} | Detail |`,
    );
    lines.push(`| ${"-".repeat(38)} | ${"-".repeat(7)} | ${"-".repeat(7)} | ------ |`);
    for (const row of rows) {
      lines.push(
        `| ${row.name.padEnd(38)} | ${row.status.padEnd(7)} | ${row.source.padEnd(7)} | ${row.detail ?? row.value ?? ""} |`,
      );
    }
  }

  if (report.warnings.length > 0) {
    lines.push("", "Non-fatal warnings:");
    for (const warning of report.warnings) lines.push(`  - ${warning}`);
  }

  return `${lines.join("\n")}\n`;
}

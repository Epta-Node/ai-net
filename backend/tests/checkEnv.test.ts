/**
 * `.env.example` ↔ config schema drift checker.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { diffEnvExample, formatDiff, parseEnvExample } from "../scripts/validate-env-example";
import { envSchema } from "../src/config";

describe("check:env", () => {
  it("ignores comments and blank lines when parsing", () => {
    expect(parseEnvExample("# KEY=ignored\n\nOTHER=value\nTHIRD =\n")).toEqual([
      "OTHER",
      "THIRD",
    ]);
  });

  it("fails on a schema variable that has no example entry", () => {
    const first = Object.keys(envSchema.shape)[0]!;
    const diff = diffEnvExample("NODE_ENV=development\n");
    expect(diff.missing).toContain(first);
    expect(formatDiff(diff)).toContain("missing from .env.example");
  });

  it("warns (without failing) on stale and duplicated example keys", () => {
    const keys = Object.keys(envSchema.shape);
    const content = `${keys.map((key) => `${key}=value`).join("\n")}\n${keys[0]}=again\nRETIRED_KEY=1\n`;
    const diff = diffEnvExample(content);
    expect(diff.missing).toEqual([]);
    expect(diff.duplicates).toContain(keys[0]);
    expect(diff.stale).toContain("RETIRED_KEY");
    const output = formatDiff(diff);
    expect(output).toContain("stale .env.example");
    expect(output).not.toContain("missing from .env.example");
  });

  it("keeps the committed .env.example in sync with the schema", () => {
    const content = readFileSync(resolve(__dirname, "../.env.example"), "utf-8");
    expect(diffEnvExample(content).missing).toEqual([]);
  });
});

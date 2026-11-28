import { describe, expect, it } from "vitest";
import {
  LIMITS,
  ValidationError,
  charLength,
  isUuid,
  optionalLastStep,
  optionalPosition,
  optionalStatus,
  optionalText,
  requiredName,
  sanitizeClientId,
} from "../../../src/shared/validation";

describe("validation (SEC-10)", () => {
  it("counts characters, not UTF-16 units", () => {
    expect(charLength("Phở")).toBe(3);
    expect(charLength("🍲🍲")).toBe(2);
  });

  it("accepts text up to the limit and rejects longer text", () => {
    const max = "a".repeat(LIMITS.recipeName);
    expect(optionalText({ name: max }, "name", LIMITS.recipeName)).toBe(max);
    expect(() => optionalText({ name: `${max}a` }, "name", LIMITS.recipeName)).toThrow(ValidationError);
  });

  it("rejects non-text values and NUL characters", () => {
    expect(() => optionalText({ name: 5 }, "name", 10)).toThrow(ValidationError);
    expect(() => optionalText({ name: "a\u0000b" }, "name", 10)).toThrow(ValidationError);
    expect(optionalText({}, "name", 10)).toBeUndefined();
  });

  it("requires a non-blank name", () => {
    expect(() => requiredName({ name: "   " }, "name", 10)).toThrow(ValidationError);
    expect(requiredName({ name: "Chè" }, "name", 10)).toBe("Chè");
  });

  it("checks positions, status and last step", () => {
    expect(optionalPosition({ position: 1.5 })).toBe(1.5);
    expect(() => optionalPosition({ position: Number.NaN })).toThrow(ValidationError);
    expect(() => optionalPosition({ position: "1" })).toThrow(ValidationError);
    expect(optionalStatus({ status: "finished" })).toBe("finished");
    expect(() => optionalStatus({ status: "deleted" })).toThrow(ValidationError);
    expect(optionalLastStep({ last_step: 3 })).toBe(3);
    expect(() => optionalLastStep({ last_step: 4 })).toThrow(ValidationError);
  });

  it("only keeps client ids that are UUIDs", () => {
    const id = "3F2504E0-4F89-41D3-9A0C-0305E82C3301";
    expect(isUuid(id)).toBe(true);
    expect(sanitizeClientId(id)).toBe(id.toLowerCase());
    expect(sanitizeClientId("<script>")).toBe("");
    expect(sanitizeClientId(null)).toBe("");
  });
});

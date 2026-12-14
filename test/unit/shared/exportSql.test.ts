import { describe, expect, it } from "vitest";
import { exportToSql, parseExportFile, sqlText } from "../../../src/shared/exportSql";
import type { ExportFile } from "../../../src/shared/types";

const file: ExportFile = {
  format: "ba-recipes-export",
  version: 1,
  exported_at: "2026-11-28T00:00:00.000Z",
  recipes: [
    {
      id: "6a1d8a52-3a3e-4a3f-9d0e-6a1d8a523a3e",
      name: "Ba's thịt kho",
      note: "Don't rush it; let it simmer",
      status: "finished",
      last_step: 3,
      created_at: 1,
      updated_at: 2,
      ingredients: [{ id: "7b2e9b63-4b4f-4b40-8e1f-7b2e9b634b4f", position: 1, amount: "2 tbsp", name: "nước mắm", note: "" }],
      steps: [{ id: "8c3fac74-5c50-4c51-9f20-8c3fac745c50", position: 1, text: "Line one\nLine two" }],
    },
  ],
};

describe("export to SQL (T-8 restore path)", () => {
  it("quotes single quotes", () => {
    expect(sqlText("Ba's")).toBe("'Ba''s'");
  });

  it("writes one statement per recipe, ingredient and step with text intact", () => {
    const sql = exportToSql(file, 2);
    expect(sql).toHaveLength(3);
    expect(sql[0]).toMatch(/^INSERT INTO recipes \(id, user_id, .*\) VALUES \('[0-9a-f-]{36}', 2, /);
    expect(sql[0]).toContain("'Ba''s thịt kho'");
    expect(sql[0]).toContain("'Don''t rush it; let it simmer'");
    expect(sql[0]).toContain("nuoc mam");
    expect(sql[1]).toContain("'nước mắm'");
    expect(sql[2]).toContain("'Line one\nLine two'");
  });

  it("rejects files that are not exports or have bad ids", () => {
    expect(() => parseExportFile({ format: "other", version: 1, recipes: [] })).toThrow();
    const bad = structuredClone(file);
    (bad.recipes[0] as { id: string }).id = "1'); DROP TABLE recipes; --";
    expect(() => exportToSql(bad, 1)).toThrow();
  });

  it("refuses a person id that is not a positive whole number", () => {
    expect(() => exportToSql(file, 0)).toThrow();
    expect(() => exportToSql(file, 1.5)).toThrow();
    expect(() => exportToSql(file, Number.NaN)).toThrow();
  });
});

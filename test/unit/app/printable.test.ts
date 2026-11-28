import { describe, expect, it } from "vitest";
import { escapeHtml, printableDocument } from "../../../src/app/printable";
import type { ExportFile } from "../../../src/shared/types";

describe("printable copy (FR-10)", () => {
  it("escapes HTML in recipe text", () => {
    expect(escapeHtml(`<img src=x onerror="alert(1)">&'`)).toBe("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&#39;");
  });

  it("lists finished recipes alphabetically, drafts after, with no script tags", () => {
    const base = { note: "", last_step: 3, created_at: 1, updated_at: 1, ingredients: [], steps: [] };
    const file: ExportFile = {
      format: "ba-recipes-export",
      version: 1,
      exported_at: "2026-11-28T00:00:00.000Z",
      recipes: [
        { ...base, id: "1", name: "Chè <b>ba màu</b>", status: "finished" },
        { ...base, id: "2", name: "Bún bò", status: "finished" },
        { ...base, id: "3", name: "An draft", status: "draft" },
      ],
    };
    const html = printableDocument(file);
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("Chè &lt;b&gt;ba màu&lt;/b&gt;");
    expect(html.indexOf("Bún bò")).toBeLessThan(html.indexOf("Chè"));
    expect(html.indexOf("Chè")).toBeLessThan(html.indexOf("An draft"));
  });
});

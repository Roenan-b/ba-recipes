import { describe, expect, it } from "vitest";
import { buildSearchText, escapeLike, fold } from "../../../src/shared/fold";

describe("fold (accent-insensitive search, FR-7)", () => {
  it("strips Vietnamese diacritics and lowercases", () => {
    expect(fold("Thịt kho trứng")).toBe("thit kho trung");
    expect(fold("NƯỚC MẮM")).toBe("nuoc mam");
    expect(fold("Bánh xèo")).toBe("banh xeo");
  });

  it("maps đ and Đ to d, which NFD alone does not do", () => {
    expect(fold("Đậu phụ")).toBe("dau phu");
    expect(fold("đường")).toBe("duong");
  });

  it("treats precomposed and decomposed input the same", () => {
    const decomposed = "Phở".normalize("NFD");
    expect(fold(decomposed)).toBe(fold("Phở"));
    expect(fold("Phở")).toBe("pho");
  });

  it("builds search text from the name and every ingredient name", () => {
    const text = buildSearchText("Thịt kho trứng", ["nước mắm", "Trứng vịt"]);
    expect(text).toContain("thit kho trung");
    expect(text).toContain("nuoc mam");
    expect(text).toContain("trung vit");
  });
});

describe("escapeLike", () => {
  it("escapes LIKE wildcards and the escape character", () => {
    expect(escapeLike("100%")).toBe("100\\%");
    expect(escapeLike("a_b")).toBe("a\\_b");
    expect(escapeLike("back\\slash")).toBe("back\\\\slash");
  });
});

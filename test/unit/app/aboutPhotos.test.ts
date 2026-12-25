import { describe, expect, it } from "vitest";
import { GROUPS, PHOTOS } from "../../../src/app/about/photos";

describe("About page photos", () => {
  it("puts every photo in a known group, with alt text and a size", () => {
    for (const photo of PHOTOS) {
      expect(GROUPS).toContain(photo.group);
      expect(photo.alt.length).toBeGreaterThan(10);
      expect(photo.width).toBeGreaterThan(0);
      expect(photo.height).toBeGreaterThan(0);
    }
  });

  it("credits every photo that came from Wikimedia Commons", () => {
    const commons = PHOTOS.filter((p) => p.src.includes("commons-"));
    expect(commons).toHaveLength(6);
    for (const photo of commons) {
      expect(photo.credit?.author).toBeTruthy();
      expect(photo.credit?.license).toBeTruthy();
      expect(photo.credit?.sourceUrl).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      if (/^CC BY/.test(photo.credit?.license ?? "")) {
        expect(photo.credit?.licenseUrl).toMatch(/^https:\/\/creativecommons\.org\/licenses\//);
        expect(photo.credit?.changes).toBeTruthy();
      }
    }
  });

  it("shows a photo for each city the About page names", () => {
    for (const city of ["Da Nang", "Hoi An", "Hanoi"] as const) {
      expect(PHOTOS.some((p) => p.group === city)).toBe(true);
    }
  });
});

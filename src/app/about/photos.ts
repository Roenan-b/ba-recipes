/**
 * Photos for the About page, shown under the place they were taken.
 *
 * To add one: put the picture in src/app/about/photos/ (a JPEG about 1200
 * pixels wide and under 300 KB loads quickly on a phone), import it below
 * and add an entry. Photos that are not your own need the photographer's
 * name and license in `credit`, and the license has to allow reuse.
 */
export const PLACES = ["Da Nang", "Hoi An", "Hanoi"] as const;
export type Place = (typeof PLACES)[number];

export interface AboutPhoto {
  /** The imported file, for example `import dragonBridge from "./photos/dragon-bridge.jpg"`. */
  src: string;
  place: Place;
  /** What the photo shows, read aloud by screen readers. */
  alt: string;
  caption?: string;
  /** Photographer and license, for photos that are not your own. */
  credit?: string;
}

export const PHOTOS: AboutPhoto[] = [];

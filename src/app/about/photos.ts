/**
 * Photos for the About page, shown in groups (a place, or an occasion such as
 * Tết) in the order of GROUPS. A group with no photos is not shown.
 *
 * To add one: put the picture in src/app/about/photos/ (a JPEG about 1200
 * pixels wide and under 300 KB loads quickly on a phone), with its location
 * and camera data removed, import it below and add an entry. Photos that are
 * not your own need the photographer's name and license in `credit`, and the
 * license has to allow reuse.
 */
import daNangCityView from "./photos/da-nang-city-view.jpg";
import daNangCoast from "./photos/da-nang-coast.jpg";
import daNangLookout from "./photos/da-nang-lookout.jpg";
import haLongBay from "./photos/ha-long-bay.jpg";
import haLongBayBoatThree from "./photos/ha-long-bay-boat-three.jpg";
import haLongBayBoatTwo from "./photos/ha-long-bay-boat-two.jpg";
import hoiAnLanterns from "./photos/hoi-an-lanterns.jpg";
import tetFamily from "./photos/tet-family.jpg";

export const GROUPS = ["Da Nang", "Hoi An", "Ha Long Bay, near Hanoi", "Tết"] as const;
export type Group = (typeof GROUPS)[number];

export interface AboutPhoto {
  /** The imported file, for example `import dragonBridge from "./photos/dragon-bridge.jpg"`. */
  src: string;
  group: Group;
  /** What the photo shows, read aloud by screen readers. */
  alt: string;
  /** Pixel size of the file, so the page keeps its place while photos load. */
  width: number;
  height: number;
  caption?: string;
  /** Photographer and license, for photos that are not your own. */
  credit?: string;
}

export const PHOTOS: AboutPhoto[] = [
  {
    src: daNangLookout,
    group: "Da Nang",
    alt: "A hiker in a cap on a forested lookout above the beach and the sea",
    width: 1200,
    height: 900,
  },
  {
    src: daNangCityView,
    group: "Da Nang",
    alt: "A misty view from a hilltop over the city and a small lake",
    width: 1200,
    height: 1600,
  },
  {
    src: daNangCoast,
    group: "Da Nang",
    alt: "Green hills meeting a deep blue sea along a rocky coastline",
    width: 1200,
    height: 1600,
  },
  {
    src: hoiAnLanterns,
    group: "Hoi An",
    alt: "Someone in a conical hat in front of a shop full of silk lanterns",
    width: 1080,
    height: 1080,
  },
  {
    src: haLongBay,
    group: "Ha Long Bay, near Hanoi",
    alt: "Limestone islands rising out of green water under a cloudy sky",
    width: 1200,
    height: 1600,
  },
  {
    src: haLongBayBoatThree,
    group: "Ha Long Bay, near Hanoi",
    alt: "Three people sitting on a boat with limestone islands behind them",
    width: 1200,
    height: 1600,
  },
  {
    src: haLongBayBoatTwo,
    group: "Ha Long Bay, near Hanoi",
    alt: "Two people on a boat deck with a green island behind them",
    width: 1200,
    height: 1600,
  },
  {
    src: tetFamily,
    group: "Tết",
    alt: "A family of five beside a blossom tree hung with red New Year banners",
    width: 1000,
    height: 1333,
  },
];

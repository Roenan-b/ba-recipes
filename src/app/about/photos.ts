/**
 * Photos for the About page, shown in groups (a place, or an occasion such as
 * Tết) in the order of GROUPS. A group with no photos is not shown.
 *
 * To add one: put the picture in src/app/about/photos/ (a JPEG about 1200
 * pixels wide and under 300 KB loads quickly on a phone), with its location
 * and camera data removed, import it below and add an entry. Photos that are
 * not your own need `credit`: the photographer, a license that allows reuse
 * and the source page, which the page shows under the photo. The photos
 * whose names start with commons- came from Wikimedia Commons; their
 * licenses are listed in photos/CREDITS.md.
 */
import daNangCityView from "./photos/da-nang-city-view.jpg";
import daNangCoast from "./photos/da-nang-coast.jpg";
import daNangLookout from "./photos/da-nang-lookout.jpg";
import haLongBay from "./photos/ha-long-bay.jpg";
import haLongBayBoatThree from "./photos/ha-long-bay-boat-three.jpg";
import haLongBayBoatTwo from "./photos/ha-long-bay-boat-two.jpg";
import hoiAnLanterns from "./photos/hoi-an-lanterns.jpg";
import tetFamily from "./photos/tet-family.jpg";
import commonsDaNangSkyline from "./photos/commons-da-nang-skyline-night.jpg";
import commonsDaNangSunrise from "./photos/commons-da-nang-han-river-sunrise.jpg";
import commonsHanoiEvening from "./photos/commons-hanoi-hoan-kiem-evening.jpg";
import commonsHanoiNight from "./photos/commons-hanoi-hoan-kiem-night.jpg";
import commonsHoiAnBridge from "./photos/commons-hoi-an-bridge-lanterns.jpg";
import commonsHoiAnStreet from "./photos/commons-hoi-an-street-evening.jpg";

export const GROUPS = ["Da Nang", "Hoi An", "Hanoi", "Ha Long Bay, near Hanoi", "Tết"] as const;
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
  /** For photos that are not your own: who took it and the license that allows reuse. */
  credit?: PhotoCredit;
}

export interface PhotoCredit {
  author: string;
  /** Short license name, for example "CC BY-SA 4.0" or "Public domain". */
  license: string;
  /** The license text, when the license has one. */
  licenseUrl?: string;
  /** The photo's page at its source, which lists the author and license. */
  sourceUrl: string;
  /** Where it came from, for example "Wikimedia Commons". */
  sourceName: string;
  /** What was changed, which CC BY and CC BY-SA licenses ask you to say. */
  changes?: string;
}

const COMMONS = "Wikimedia Commons";
const RESIZED = "Resized and compressed.";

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
    src: commonsDaNangSunrise,
    group: "Da Nang",
    alt: "The Han River at sunrise under a pink and grey sky, with a cable bridge and city towers along the shore",
    width: 960,
    height: 495,
    credit: {
      author: "Christophe95",
      license: "CC BY-SA 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
      sourceUrl: "https://commons.wikimedia.org/wiki/File:Han_River_in_Da_Nang_at_sunrise.jpg",
      sourceName: COMMONS,
      changes: RESIZED,
    },
  },
  {
    src: commonsDaNangSkyline,
    group: "Da Nang",
    alt: "The Da Nang skyline at night, its towers and a cable bridge lit up over the river",
    width: 1200,
    height: 675,
    credit: {
      author: "NGO TUNG",
      license: "CC0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      sourceUrl: "https://commons.wikimedia.org/wiki/File:Bright_Da_Nang_skyline_(Unsplash).jpg",
      sourceName: COMMONS,
    },
  },
  {
    src: hoiAnLanterns,
    group: "Hoi An",
    alt: "Someone in a conical hat in front of a shop full of silk lanterns",
    width: 1080,
    height: 1080,
  },
  {
    src: commonsHoiAnBridge,
    group: "Hoi An",
    alt: "A footbridge over the river in Hoi An's old town, hung with colorful paper lanterns",
    width: 1200,
    height: 673,
    credit: {
      author: "David McKelvey",
      license: "CC BY 2.0",
      licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
      sourceUrl: "https://commons.wikimedia.org/wiki/File:Crossing_the_Bridge,_Hoi_An_Ancient_Town,_Vietnam_(6944149870).jpg",
      sourceName: COMMONS,
      changes: RESIZED,
    },
  },
  {
    src: commonsHoiAnStreet,
    group: "Hoi An",
    alt: "Silk lanterns strung over Nguyen Thai Hoc Street in the old town at dusk, with cyclos and old yellow houses",
    width: 960,
    height: 720,
    credit: {
      author: "Edgardo W. Olivera",
      license: "CC BY 2.0",
      licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Calle_Nguyen_Thai_Hoc_al_anochecer,_Ciudad_Vieja_de_Hoi_An,_Vietnam_(38559354010).jpg",
      sourceName: COMMONS,
      changes: RESIZED,
    },
  },
  {
    src: commonsHanoiEvening,
    group: "Hanoi",
    alt: "Hoan Kiem Lake at sunset, with the Turtle Tower on its island and a walker on the lakeside path",
    width: 1200,
    height: 900,
    credit: {
      author: "Caitriana Nicholson",
      license: "CC BY-SA 2.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
      sourceUrl: "https://commons.wikimedia.org/wiki/File:Evening_at_Hoan_Kiem_Lake_(4855942173).jpg",
      sourceName: COMMONS,
      changes: RESIZED,
    },
  },
  {
    src: commonsHanoiNight,
    group: "Hanoi",
    alt: "Hoan Kiem Lake at night through tree branches, with the lit Turtle Tower and shore lights on the water",
    width: 960,
    height: 720,
    credit: {
      author: "Stephan Klage",
      license: "Public domain",
      sourceUrl: "https://commons.wikimedia.org/wiki/File:269_abendlicher_Hoan-Kiem-See.JPG",
      sourceName: COMMONS,
    },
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

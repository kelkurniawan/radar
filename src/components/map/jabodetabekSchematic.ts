import { buildSmoothPath, type Point } from "./mapGeometry";

/**
 * Stylised schematic geography for Jabodetabek.
 *
 * Everything is drawn in the schematic core coordinate system (1000 x 660)
 * plus a generous bleed: open sea + islands to the north, hill ridges to the
 * south, and extended plains east/west so tall or wide containers always show
 * finished map instead of empty canvas. All values are hand-tuned constants —
 * nothing here touches the DOM, so module scope is SSR-safe.
 */

type Coord = readonly [number, number];

function toPoints(coords: readonly Coord[]): Point[] {
  return coords.map(([x, y]) => ({ x, y }));
}

function path(coords: readonly Coord[], tension = 0.8, closed = false): string {
  return buildSmoothPath(toPoints(coords), { tension, closed });
}

function closedShape(coords: readonly Coord[], tension = 0.6): string {
  return `${path(coords, tension, true)}`;
}

/* -------------------------------------------------------------------------- */
/*  Coastline & land                                                          */
/* -------------------------------------------------------------------------- */

/** Java Sea coastline, west to east. y ≈ 0 is the top of the core rectangle. */
const COASTLINE: Coord[] = [
  [-2600, -176],
  [-1900, -152],
  [-1300, -122],
  [-800, -98],
  [-420, -72],
  [-160, -58],
  [0, -40],
  [60, -46],
  [112, -30],
  [170, -10],
  [225, 8],
  [268, 30],
  [302, 46],
  [345, 55],
  [382, 56],
  [420, 50],
  [458, 58],
  [490, 74],
  [524, 64],
  [556, 50],
  [610, 41],
  [655, 34],
  [695, 22],
  [735, 5],
  [770, -14],
  [820, -36],
  [900, -58],
  [1000, -84],
  [1120, -108],
  [1300, -122],
  [1600, -140],
  [2100, -152],
  [2800, -176],
];

export const COASTLINE_PATH = path(COASTLINE, 0.85);

/** Closed land mass: coastline, then down and around the far bleed. */
export const LAND_PATH = `${COASTLINE_PATH} L 2800 2700 L -2600 2700 Z`;

/** Parallel "shore foam" lines that sit in the water just off the coast. */
export const SHORE_FOAM_PATHS: Array<{ d: string; opacity: number; width: number }> = [
  { d: COASTLINE_PATH, opacity: 0.5, width: 2.4 },
  { d: COASTLINE_PATH, opacity: 0.28, width: 1.8 },
];

/* -------------------------------------------------------------------------- */
/*  Regions                                                                   */
/* -------------------------------------------------------------------------- */

export type RegionKey = "tangerang" | "jakarta" | "bekasi" | "depok" | "bogor";

export interface RegionShape {
  key: RegionKey;
  name: string;
  fill: string;
  path: string;
}

// Borders are tuned against the real dataset coordinates: the west edge of
// Jakarta bulges around Kalideres, dips back for Bintaro (Tangerang), the
// Jakarta/Depok line runs just north of Cinere, and Depok's southern edge
// stops short of Cibinong while Cileungsi stays in Bogor.
const TANGERANG: Coord[] = [
  [-1500, -430],
  [-650, -310],
  [60, -220],
  [200, -120],
  [268, -6],
  [250, 55],
  [238, 100],
  [236, 140],
  [250, 182],
  [286, 216],
  [328, 240],
  [342, 262],
  [340, 292],
  [332, 340],
  [322, 398],
  [260, 412],
  [185, 430],
  [115, 436],
  [40, 420],
  [-80, 432],
  [-520, 430],
  [-1500, 420],
];

const JAKARTA: Coord[] = [
  [268, -6],
  [250, 55],
  [238, 100],
  [236, 140],
  [250, 182],
  [286, 216],
  [328, 240],
  [342, 262],
  [340, 292],
  [368, 282],
  [404, 282],
  [440, 296],
  [478, 300],
  [520, 306],
  [560, 290],
  [588, 288],
  [610, 266],
  [625, 240],
  [640, 180],
  [622, 120],
  [650, 70],
  [690, 20],
  [712, -40],
  [762, -104],
  [704, -190],
  [480, -214],
  [300, -140],
];

const BEKASI: Coord[] = [
  [588, 288],
  [610, 266],
  [625, 240],
  [640, 180],
  [622, 120],
  [650, 70],
  [690, 20],
  [712, -40],
  [706, -236],
  [1500, -300],
  [2200, -320],
  [2200, 440],
  [1600, 448],
  [1250, 430],
  [1100, 424],
  [1000, 420],
  [900, 410],
  [820, 386],
  [750, 352],
  [690, 340],
  [640, 362],
  [590, 396],
  [556, 420],
  [575, 385],
  [585, 335],
];

const DEPOK: Coord[] = [
  [340, 292],
  [368, 282],
  [404, 282],
  [440, 296],
  [478, 300],
  [520, 306],
  [560, 290],
  [588, 288],
  [585, 335],
  [575, 385],
  [556, 420],
  [520, 416],
  [470, 420],
  [420, 426],
  [372, 420],
  [322, 398],
  [332, 340],
];

const BOGOR: Coord[] = [
  [-1600, 432],
  [-520, 430],
  [-80, 432],
  [40, 420],
  [115, 436],
  [185, 430],
  [260, 412],
  [322, 398],
  [372, 420],
  [420, 426],
  [470, 420],
  [520, 416],
  [556, 420],
  [590, 396],
  [640, 362],
  [690, 340],
  [750, 352],
  [820, 386],
  [900, 410],
  [1000, 420],
  [1100, 424],
  [1250, 430],
  [1600, 448],
  [2200, 440],
  [2200, 2700],
  [-1600, 2700],
];

export const REGION_SHAPES: RegionShape[] = [
  { key: "tangerang", name: "Tangerang", fill: "#F0E9DA", path: closedShape(TANGERANG) },
  { key: "bogor", name: "Bogor", fill: "#E8E2D2", path: closedShape(BOGOR) },
  { key: "bekasi", name: "Bekasi", fill: "#EDE6D7", path: closedShape(BEKASI) },
  { key: "depok", name: "Depok", fill: "#F1EBDE", path: closedShape(DEPOK) },
  { key: "jakarta", name: "Jakarta", fill: "#F4EFE3", path: closedShape(JAKARTA) },
];

/** Inland administrative boundaries (shared borders between regions). */
const BOUNDARIES: Coord[][] = [
  // Tangerang | Jakarta
  [
    [268, -6],
    [250, 55],
    [238, 100],
    [236, 140],
    [250, 182],
    [286, 216],
    [328, 240],
    [342, 262],
    [340, 292],
  ],
  // Tangerang | Depok
  [
    [340, 292],
    [332, 340],
    [322, 398],
  ],
  // Tangerang | Bogor
  [
    [322, 398],
    [260, 412],
    [185, 430],
    [115, 436],
    [40, 420],
    [-80, 432],
    [-520, 430],
  ],
  // Jakarta | Depok
  [
    [340, 292],
    [368, 282],
    [404, 282],
    [440, 296],
    [478, 300],
    [520, 306],
    [560, 290],
    [588, 288],
  ],
  // Jakarta | Bekasi
  [
    [588, 288],
    [610, 266],
    [625, 240],
    [640, 180],
    [622, 120],
    [650, 70],
    [690, 20],
  ],
  // Depok | Bekasi
  [
    [588, 288],
    [585, 335],
    [575, 385],
    [556, 420],
  ],
  // Depok | Bogor
  [
    [556, 420],
    [520, 416],
    [470, 420],
    [420, 426],
    [372, 420],
    [322, 398],
  ],
  // Bekasi | Bogor
  [
    [556, 420],
    [590, 396],
    [640, 362],
    [690, 340],
    [750, 352],
    [820, 386],
    [900, 410],
    [1000, 420],
    [1100, 424],
    [1250, 430],
    [1600, 448],
    [2200, 440],
  ],
];

export const BOUNDARY_PATHS: string[] = BOUNDARIES.map((coords) => path(coords, 0.55));

/* -------------------------------------------------------------------------- */
/*  Water features                                                            */
/* -------------------------------------------------------------------------- */

export const RIVER_PATHS: Array<{ d: string; width: number; opacity: number }> = [
  // Ciliwung: Bogor highlands -> Depok -> Jakarta -> Jakarta Bay
  {
    d: path(
      [
        [462, 742],
        [446, 664],
        [432, 618],
        [418, 575],
        [420, 535],
        [446, 486],
        [442, 440],
        [452, 396],
        [445, 352],
        [447, 312],
        [456, 276],
        [462, 236],
        [452, 198],
        [466, 164],
        [458, 130],
        [468, 100],
        [468, 36],
      ],
      0.9,
    ),
    width: 3.4,
    opacity: 0.78,
  },
  // Cisadane: Tangerang
  {
    d: path(
      [
        [152, 624],
        [162, 520],
        [146, 450],
        [158, 390],
        [136, 330],
        [146, 270],
        [128, 210],
        [136, 150],
        [120, 90],
        [114, 30],
        [104, -56],
      ],
      0.9,
    ),
    width: 2.8,
    opacity: 0.6,
  },
  // Kali Bekasi
  {
    d: path(
      [
        [716, 706],
        [742, 610],
        [760, 530],
        [746, 460],
        [768, 390],
        [752, 320],
        [772, 250],
        [758, 180],
        [772, 110],
        [762, 50],
        [770, -34],
      ],
      0.9,
    ),
    width: 2.6,
    opacity: 0.55,
  },
];

/** Long, soft swell lines in the open sea (only land-covered parts disappear). */
export const SWELL_PATHS: Array<{ d: string; opacity: number; width: number }> = [
  {
    d: path(
      [
        [-1600, -46],
        [-1000, -30],
        [-400, -52],
        [140, -34],
        [420, -46],
        [700, -30],
        [1000, -52],
        [1500, -34],
        [2300, -50],
      ],
      0.9,
    ),
    opacity: 0.42,
    width: 2,
  },
  {
    d: path(
      [
        [-1600, -112],
        [-1000, -94],
        [-400, -118],
        [100, -98],
        [520, -112],
        [900, -96],
        [1400, -120],
        [1900, -102],
        [2400, -116],
      ],
      0.9,
    ),
    opacity: 0.34,
    width: 1.8,
  },
  {
    d: path(
      [
        [-1600, -196],
        [-900, -176],
        [-240, -204],
        [320, -180],
        [880, -202],
        [1500, -178],
        [2300, -200],
      ],
      0.9,
    ),
    opacity: 0.3,
    width: 1.8,
  },
  {
    d: path(
      [
        [-1700, -318],
        [-900, -296],
        [-180, -326],
        [460, -300],
        [1080, -328],
        [1700, -302],
        [2400, -322],
      ],
      0.9,
    ),
    opacity: 0.26,
    width: 1.7,
  },
  {
    d: path(
      [
        [-1700, -486],
        [-800, -462],
        [0, -492],
        [760, -466],
        [1500, -494],
        [2400, -470],
      ],
      0.9,
    ),
    opacity: 0.22,
    width: 1.6,
  },
  {
    d: path(
      [
        [-1700, -716],
        [-700, -690],
        [200, -722],
        [1040, -694],
        [1800, -724],
      ],
      0.9,
    ),
    opacity: 0.18,
    width: 1.6,
  },
  {
    d: path(
      [
        [-1700, -1010],
        [-600, -984],
        [400, -1016],
        [1300, -988],
        [2400, -1014],
      ],
      0.9,
    ),
    opacity: 0.15,
    width: 1.5,
  },
];

/** Small hand-drawn wave ticks inside the bay. */
export const BAY_WAVE_PATHS: string[] = [
  "M 326 40 q 9 -6 18 0 t 18 0",
  "M 606 18 q 8 -5 16 0 t 16 0",
  "M 712 2 q 7 -5 14 0 t 14 0",
  "M 112 16 q 7 -5 14 0 t 14 0",
];

/** Pulau Seribu style island cluster far north (visible in tall containers). */
const ISLANDS: Coord[][] = [
  [
    [496, -318],
    [510, -327],
    [524, -318],
    [516, -306],
    [500, -307],
  ],
  [
    [538, -296],
    [548, -303],
    [557, -295],
    [549, -286],
    [539, -289],
  ],
  [
    [546, -338],
    [560, -344],
    [570, -334],
    [558, -325],
    [546, -328],
  ],
  [
    [584, -312],
    [595, -319],
    [602, -309],
    [592, -301],
    [584, -305],
  ],
  [
    [462, -286],
    [470, -292],
    [477, -285],
    [470, -278],
    [463, -281],
  ],
];

export const ISLAND_PATHS: string[] = ISLANDS.map((coords) => path(coords, 0.9, true));

/* -------------------------------------------------------------------------- */
/*  Transit (rail) + roads                                                    */
/* -------------------------------------------------------------------------- */

export const RAIL_PATHS: string[] = [
  // Jakarta Kota -> Manggarai -> Depok -> Bogor
  path(
    [
      [456, 86],
      [452, 140],
      [460, 186],
      [470, 214],
      [458, 258],
      [452, 300],
      [449, 346],
      [444, 386],
      [432, 430],
      [426, 492],
      [418, 560],
      [436, 640],
      [452, 742],
    ],
    0.9,
  ),
  // Loop line around central Jakarta
  path(
    [
      [456, 86],
      [488, 104],
      [510, 132],
      [504, 168],
      [482, 194],
      [470, 214],
      [444, 198],
      [426, 168],
      [436, 128],
      [456, 86],
    ],
    0.9,
  ),
  // Tangerang line
  path(
    [
      [436, 130],
      [382, 140],
      [322, 150],
      [252, 156],
      [182, 162],
      [122, 166],
      [62, 158],
      [-30, 150],
      [-300, 140],
      [-700, 132],
    ],
    0.9,
  ),
  // Rangkasbitung / Serpong line
  path(
    [
      [470, 214],
      [420, 232],
      [368, 256],
      [310, 278],
      [254, 292],
      [200, 298],
      [150, 320],
      [64, 372],
      [-40, 420],
      [-220, 476],
      [-520, 560],
    ],
    0.9,
  ),
  // Bekasi / Cikarang line
  path(
    [
      [456, 86],
      [488, 104],
      [524, 132],
      [560, 158],
      [588, 180],
      [640, 190],
      [700, 198],
      [760, 206],
      [840, 218],
      [920, 228],
      [1020, 238],
      [1140, 246],
      [1340, 250],
      [1700, 248],
    ],
    0.9,
  ),
  // Airport rail link
  path(
    [
      [436, 130],
      [392, 118],
      [334, 100],
      [264, 88],
      [206, 82],
      [184, 78],
    ],
    0.9,
  ),
  // Nambo branch
  path(
    [
      [444, 386],
      [474, 422],
      [504, 460],
      [528, 498],
    ],
    0.9,
  ),
];

export const STATION_POINTS: Point[] = toPoints([
  [456, 86], // Jakarta Kota
  [470, 214], // Manggarai
  [560, 158], // Jatinegara
  [444, 386], // Depok / Citayam
  [418, 560], // Bogor
  [436, 130], // Duri
  [182, 162], // Tangerang
  [200, 298], // Serpong
  [184, 78], // Soekarno-Hatta
  [760, 206], // Bekasi
  [1020, 238], // Cikarang
]);

export const ROAD_PATHS: Array<{ d: string; width: number }> = [
  // Jagorawi: Jakarta -> Depok -> Bogor
  {
    d: path(
      [
        [522, 200],
        [512, 260],
        [498, 320],
        [474, 390],
        [456, 460],
        [446, 524],
        [454, 588],
        [440, 654],
        [476, 744],
        [504, 860],
        [540, 1020],
      ],
      0.9,
    ),
    width: 3.2,
  },
  // Jakarta - Cikampek
  {
    d: path(
      [
        [480, 158],
        [560, 166],
        [640, 190],
        [760, 236],
        [880, 276],
        [1010, 306],
        [1160, 336],
        [1420, 360],
        [1900, 372],
      ],
      0.9,
    ),
    width: 3.2,
  },
  // Jakarta - Merak (Tangerang)
  {
    d: path(
      [
        [476, 156],
        [402, 188],
        [330, 202],
        [252, 192],
        [162, 176],
        [60, 160],
        [-100, 142],
        [-340, 130],
        [-800, 122],
      ],
      0.9,
    ),
    width: 3.2,
  },
  // Jakarta Outer Ring Road (east arc)
  {
    d: path(
      [
        [562, 162],
        [584, 212],
        [604, 262],
        [642, 302],
        [702, 302],
        [762, 272],
        [802, 222],
        [848, 168],
      ],
      0.9,
    ),
    width: 2.8,
  },
  // Inner ring connector (west arc)
  {
    d: path(
      [
        [402, 190],
        [372, 228],
        [352, 268],
        [356, 300],
        [392, 322],
      ],
      0.9,
    ),
    width: 2.4,
  },
];

/* -------------------------------------------------------------------------- */
/*  Southern hills (bleed) + contours                                         */
/* -------------------------------------------------------------------------- */

function ridgePath(coords: readonly Coord[]): string {
  const open = path(coords, 0.9);
  return `${open} L 2600 2760 L -1800 2760 Z`;
}

export const RIDGE_PATHS: Array<{ d: string; fill: string }> = [
  {
    d: ridgePath([
      [-1500, 902],
      [-900, 848],
      [-400, 798],
      [-40, 814],
      [150, 744],
      [290, 702],
      [420, 736],
      [540, 698],
      [660, 728],
      [790, 702],
      [940, 730],
      [1110, 708],
      [1340, 746],
      [1700, 784],
      [2300, 802],
    ]),
    fill: "#EAE4D5",
  },
  {
    d: ridgePath([
      [-1600, 1014],
      [-820, 950],
      [-320, 920],
      [60, 900],
      [230, 846],
      [400, 866],
      [560, 822],
      [720, 860],
      [900, 830],
      [1080, 862],
      [1300, 842],
      [1600, 876],
      [2300, 904],
    ]),
    fill: "#E3DCCB",
  },
  {
    d: ridgePath([
      [-1600, 1146],
      [-800, 1088],
      [-180, 1058],
      [160, 1030],
      [360, 1002],
      [560, 1026],
      [760, 984],
      [960, 1018],
      [1220, 992],
      [1520, 1022],
      [2300, 1054],
    ]),
    fill: "#DCD5C3",
  },
];

const HILL_CONTOURS: Coord[][] = [
  [
    [520, 632],
    [556, 612],
    [598, 626],
    [592, 650],
    [548, 654],
  ],
  [
    [540, 632],
    [560, 622],
    [580, 630],
    [574, 642],
    [552, 642],
  ],
  [
    [84, 604],
    [122, 588],
    [158, 602],
    [148, 624],
    [106, 626],
  ],
  [
    [104, 604],
    [124, 596],
    [142, 604],
    [132, 614],
    [112, 614],
  ],
  [
    [700, 596],
    [740, 580],
    [778, 596],
    [764, 620],
    [716, 618],
  ],
  [
    [732, 594],
    [744, 588],
    [758, 596],
    [748, 604],
    [736, 602],
  ],
];

export const HILL_CONTOUR_PATHS: string[] = HILL_CONTOURS.map((coords) => path(coords, 0.9, true));

/* -------------------------------------------------------------------------- */
/*  Labels                                                                    */
/* -------------------------------------------------------------------------- */

export interface SchematicLabel {
  text: string;
  x: number;
  y: number;
  size: number;
  letterSpacing: number;
  tone: "region" | "bay" | "sea";
  anchor?: "start" | "middle" | "end";
}

export const SCHEMATIC_LABELS: SchematicLabel[] = [
  { text: "TANGERANG", x: 150, y: 208, size: 24, letterSpacing: 3.2, tone: "region" },
  { text: "JAKARTA", x: 486, y: 246, size: 24, letterSpacing: 3.2, tone: "region" },
  { text: "BEKASI", x: 800, y: 342, size: 24, letterSpacing: 3.2, tone: "region" },
  { text: "DEPOK", x: 385, y: 368, size: 24, letterSpacing: 3.2, tone: "region" },
  { text: "BOGOR", x: 326, y: 604, size: 24, letterSpacing: 3.2, tone: "region" },
  { text: "JAKARTA BAY", x: 500, y: 30, size: 19, letterSpacing: 3.6, tone: "bay", anchor: "middle" },
  { text: "LAUT JAWA", x: 250, y: -148, size: 21, letterSpacing: 6, tone: "sea", anchor: "middle" },
  {
    text: "KEPULAUAN SERIBU",
    x: 498,
    y: -262,
    size: 13,
    letterSpacing: 2.4,
    tone: "sea",
    anchor: "start",
  },
];

export const COMPASS = {
  cx: 934,
  cy: -122,
  radius: 24,
} as const;

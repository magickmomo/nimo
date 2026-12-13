import type { GardenLayout } from "./map-layout";
import {GALLERY_WALL} from "./gallery-wall";
import {TERMINAL} from "./terminal";

// Current garden. Keep these IDs and coordinates stable for existing saves.
export const LIVE_GARDEN_LAYOUT = {
  size: 16,
  startPosition: { x: 4, y: 4 },
  perceptionRadius: 4,
  objects: [
    {id:"tree_001",x:1,y:1,kind:"tree"},{id:"tree_002",x:6,y:1,kind:"tree"},{id:"tree_003",x:7,y:6,kind:"tree"},
    {id:"tree_004",x:1,y:7,kind:"tree"},{id:"tree_005",x:4,y:1,kind:"tree"},{id:"rock_001",x:3,y:2,kind:"rock"},{id:"rock_002",x:6,y:5,kind:"rock"},
    {id:"shrub_001",x:2,y:5,kind:"shrub"},{id:"shrub_002",x:5,y:7,kind:"shrub"},
    {id:"vending_001",x:7,y:3,kind:"machine"},
    {id:"store_001",x:11,y:4,kind:"store"},
    {id:"well_001",x:10,y:7,kind:"well"},
    {id:"plot_001",x:10,y:10,kind:"plot"},
    {id:"plot_002",x:11,y:10,kind:"plot"},
    {id:"plot_003",x:10,y:11,kind:"plot"},
    {id:"plot_004",x:11,y:11,kind:"plot"},
    {id:"garden_nook_001",x:5,y:12,kind:"garden_nook"}, // displayed (6,13); bench and light planting
    GALLERY_WALL,
    TERMINAL,
    // Monument is visually anchored here and occupies four collision tiles.
    {id:"oracle_001",x:1,y:13,kind:"oracle"},
  ],
  footprints: {
    garden_nook_001: { width: 1, height: 2, offsetY: -1 },
    oracle_001: { width: 2, height: 2 },
  },
  oracle: { objectId: "oracle_001", interactionRadius: 2 },
} as const satisfies GardenLayout;

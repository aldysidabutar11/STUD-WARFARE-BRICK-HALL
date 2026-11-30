// src/world/maps/apex/index.ts — MapDef Apex Skyport: pangkalan helipad di puncak pencakar langit di atas lautan awan senja (adaptasi
// dokumen pengguna "Blueprint Map Apex Skyport", 2026-11-30). Map TDM + Bomb Mission ke-4 (zona A = Helipad A-01 & kabin VTOL, B = Hangar
// Reaktor). Data denah & nav (layout.ts, nav.ts), collider (colliders.ts), visual (build.ts, visual/*).
import type { MapDef } from '../types';
import {
  AP_BOMB_SPAWNS, AP_BOUNDS, AP_BOXES, AP_ENV_PROBE, AP_GLASS, AP_MENU_CAM, AP_PRACTICE, AP_SITES, AP_SPAWN_YAW, AP_SPAWNS, AP_STAIRS,
  apSurfaceAt, apZoneName,
} from './layout';
import { AP_DROP_SPEC, AP_LANES, AP_NAV } from './nav';
import { AP_ATMOSPHERE, buildApex } from './build';

export const APEX: MapDef = {
  id: 'apex',
  name: 'Apex Skyport',
  desc: 'Pangkalan helipad di puncak pencakar langit di atas lautan awan senja: pesawat VTOL yang bisa dimasuki (zona A), menara ATC berkaca pecah, hangar reaktor cyan (zona B).',
  bounds: AP_BOUNDS,
  boxes: AP_BOXES,
  stairs: AP_STAIRS,
  spawnSlots: AP_SPAWNS,
  spawnYaw: AP_SPAWN_YAW,
  bombSpawnSlots: AP_BOMB_SPAWNS,
  nav: AP_NAV,
  lanes: AP_LANES,
  surfaceAt: apSurfaceAt,
  contactSurface: true,
  zoneName: apZoneName,
  practice: AP_PRACTICE,
  menuCam: AP_MENU_CAM,
  envProbe: AP_ENV_PROBE,
  atmosphere: AP_ATMOSPHERE,
  radarFloors: [-5, 0, 6],
  breakables: AP_GLASS,
  floors: 3,
  bombSites: AP_SITES,
  dropSpec: (id) => (id === 'B_DROP_MAT' ? AP_DROP_SPEC : undefined),
  build: buildApex,
};

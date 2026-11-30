// src/world/maps/lonceng/index.ts — MapDef Lembah Lonceng: desa pegunungan bersalju di malam Natal, map Bomb Mission ke-3 (zona A =
// katedral, B = panggung kereta luncur Bengkel Sinterklas). Desain bebas Claude atas permintaan pengguna 2026-11-29 ("se-kreatif &
// se-epic mungkin, unsur Natal & salju"); layout orisinal. Data denah & nav (layout.ts, nav.ts), collider (colliders.ts), visual
// (build.ts, visual/*).
import type { MapDef } from '../types';
import {
  LC_BOUNDS, LC_BOXES, LC_ENV_PROBE, LC_MENU_CAM, LC_PRACTICE, LC_SITES, LC_SPAWN_YAW, LC_SPAWNS, LC_STAIRS, lcSurfaceAt, lcZoneName,
} from './layout';
import { LC_LANES, LC_NAV } from './nav';
import { LC_ATMOSPHERE, buildLonceng } from './build';

export const LONCENG: MapDef = {
  id: 'lonceng',
  name: 'Lembah Lonceng',
  desc: 'Desa pegunungan bersalju di malam Natal: sungai beku berjembatan, katedral (zona A), bengkel Sinterklas (zona B), kereta uap — map Bomb Mission.',
  bounds: LC_BOUNDS,
  boxes: LC_BOXES,
  stairs: LC_STAIRS,
  spawnSlots: LC_SPAWNS,
  spawnYaw: LC_SPAWN_YAW,
  nav: LC_NAV,
  lanes: LC_LANES,
  surfaceAt: lcSurfaceAt,
  contactSurface: true,
  zoneName: lcZoneName,
  practice: LC_PRACTICE,
  menuCam: LC_MENU_CAM,
  envProbe: LC_ENV_PROBE,
  atmosphere: LC_ATMOSPHERE,
  bombSites: LC_SITES,
  floors: 1,
  build: buildLonceng,
};

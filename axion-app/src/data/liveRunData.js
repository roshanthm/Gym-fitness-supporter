export const ROUTE_PRESETS = [
  {
    label: 'Marine → Fort • 5.2 km',
    from: 'Marine Drive Pier',
    to: 'Fort Heritage Loop',
    targetKm: 5.20,
    pathD: 'M 68 356 C 102 396, 132 436, 166 456 C 194 472, 216 446, 228 412 C 242 374, 268 344, 298 312',
    destX: 298,
    destY: 312,
  },
  {
    label: 'Kakkanad → Ridge • 8.4 km',
    from: 'Kakkanad Tech Park',
    to: 'Hilltop Ridge',
    targetKm: 8.40,
    pathD: 'M 62 418 C 110 385, 148 340, 196 355 C 238 368, 255 318, 304 295',
    destX: 304,
    destY: 295,
  },
  {
    label: 'Lakefront → Sunset • 3.5 km',
    from: 'Central Lakefront',
    to: 'Sunset Point',
    targetKm: 3.50,
    pathD: 'M 82 325 C 128 332, 162 395, 204 422 C 244 446, 272 398, 292 362',
    destX: 292,
    destY: 362,
  },
];

export function formatMMSS(totalSec) {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// The sky is Toronto's.
//
// Its colour follows the real elevation of the sun over the University of
// Toronto, computed with the low-precision solar position formulas from the
// Astronomical Almanac (good to about a hundredth of a degree until 2050,
// which is more than a background gradient deserves).

const LAT = 43.6629, LON = -79.3957;
const rad = Math.PI / 180;

/** Elevation of the sun above Toronto's horizon, in degrees. */
export function sunElevation(date = new Date()) {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0;   // days since J2000
  const L = (280.460 + 0.9856474 * n) * rad;                      // mean longitude
  const g = (357.528 + 0.9856003 * n) * rad;                      // mean anomaly
  const lambda = L + (1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
  const eps = (23.439 - 0.0000004 * n) * rad;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) * 15 * rad; // sidereal time, as an angle
  const hourAngle = gmst + LON * rad - ra;
  return Math.asin(Math.sin(LAT * rad) * Math.sin(dec) + Math.cos(LAT * rad) * Math.cos(dec) * Math.cos(hourAngle)) / rad;
}

export function torontoTime(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

// Zenith and horizon colours at a few solar elevations. Every one of them is
// dark enough for white text.
const STOPS = [
  [-18, [3, 5, 28], [8, 14, 62]],        // night
  [-6, [9, 12, 64], [38, 30, 122]],      // nautical twilight
  [0, [14, 24, 118], [84, 52, 150]],     // the sun on the horizon
  [8, [11, 30, 156], [34, 68, 204]],     // low sun
  [30, [9, 28, 160], [24, 60, 208]],     // day
];

/** { top, bottom, night } where night runs from 0 (day) to 1 (astronomical dark). */
export function skyAt(elevation) {
  const e = Math.max(STOPS[0][0], Math.min(STOPS[STOPS.length - 1][0], elevation));
  let i = 1;
  while (i < STOPS.length - 1 && e > STOPS[i][0]) i++;
  const [e0, t0, b0] = STOPS[i - 1], [e1, t1, b1] = STOPS[i];
  const f = (e - e0) / (e1 - e0);
  const mix = (a, b) => `rgb(${a.map((x, k) => Math.round(x + (b[k] - x) * f)).join(' ')})`;
  return { top: mix(t0, t1), bottom: mix(b0, b1), night: Math.max(0, Math.min(1, (2 - elevation) / 14)) };
}

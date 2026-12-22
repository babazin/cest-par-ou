// Calculs de direction, de distance et de score. Aucun accès à la page ici.
const Geo = (() => {
  const R = 6371; // rayon moyen de la Terre, en km
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const norm360 = (d) => ((d % 360) + 360) % 360;

  // Écart signé entre deux caps, de -180 à 180 (positif = trop à droite).
  const ecart = (vise, juste) => {
    const e = norm360(vise - juste);
    return e > 180 ? e - 360 : e;
  };

  // Cap de départ du plus court chemin de a vers b, par rapport au nord géographique.
  function cap(a, b) {
    const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lon - a.lon);
    return norm360(deg(Math.atan2(
      Math.sin(dl) * Math.cos(p2),
      Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))));
  }

  function distance(a, b) {
    const p1 = rad(a.lat), p2 = rad(b.lat);
    const h = Math.sin((p2 - p1) / 2) ** 2
      + Math.cos(p1) * Math.cos(p2) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Point atteint en partant de a, au cap donné, après km kilomètres.
  function avance(a, c, km) {
    const p1 = rad(a.lat), t = rad(c), d = km / R;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t));
    const l2 = rad(a.lon) + Math.atan2(
      Math.sin(t) * Math.sin(d) * Math.cos(p1),
      Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return { lat: deg(p2), lon: deg(l2) };
  }

  // Points [lat, lon] de la ligne, sans saut au passage du 180e méridien.
  function ligne(a, c, km, n = 96) {
    const pts = [[a.lat, a.lon]];
    for (let i = 1; i <= n; i++) {
      const p = avance(a, c, (km * i) / n);
      const avant = pts[pts.length - 1][1];
      pts.push([p.lat, avant + ecart(p.lon, avant)]);
    }
    return pts;
  }

  // Distance la plus courte entre la cible et la ligne visée ; null si on vise à l'opposé.
  function passage(km, e) {
    if (Math.abs(e) >= 90) return null;
    return Math.abs(R * Math.asin(Math.sin(km / R) * Math.sin(rad(e))));
  }

  // 100 points jusqu'à 10°, puis baisse régulière jusqu'à 0 à 90°.
  function score(e) {
    const x = Math.abs(e);
    if (x <= 10) return 100;
    return Math.max(0, Math.round((100 * (90 - x)) / 80));
  }

  // Moyenne de caps : 359° et 1° donnent 0°, pas 180°.
  function moyenne(caps) {
    let x = 0, y = 0;
    for (const c of caps) { x += Math.cos(rad(c)); y += Math.sin(rad(c)); }
    return norm360(deg(Math.atan2(y, x)));
  }

  return { norm360, ecart, cap, distance, avance, ligne, passage, score, moyenne };
})();
if (typeof module !== "undefined") module.exports = Geo;

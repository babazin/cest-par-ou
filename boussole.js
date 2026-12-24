// Fusion de la boussole et du gyroscope. Aucun accès à la page ici.
//
// La boussole connaît le nord, mais elle tremble, réagit en retard et se trompe d'un angle
// qui dépend de la direction (coque, pièces du téléphone). Le gyroscope suit les rotations
// finement, mais ignore où est le nord. On garde donc le gyroscope, et on estime avec la
// boussole le décalage entre les deux. Un tour complet mesure l'erreur qui dépend de la direction.
const creerBoussole = (geo) => {
  const { norm360, ecart, moyenne } = geo;
  const rad = (d) => (d * Math.PI) / 180;
  const SECTEURS = 12;
  const TROP_VITE = 60;     // °/s : pendant le tour de réglage
  const LENT = 10;          // °/s : au-delà, le retard de la boussole fausse la comparaison
  const MEMOIRE = 20;       // s : assez long pour lisser, assez court pour suivre la dérive du gyroscope

  const historique = [];    // { t, cap } des 3 dernières secondes, nord magnétique
  let avant = null;         // dernière mesure du gyroscope
  let vitesse = 0;
  let decalage = null, age = 0;
  let modele = null;        // [c1, s1, c2, s2] : erreur selon la direction, en degrés
  let tour = null;          // réglage en cours : un tableau d'écarts par secteur

  const erreur = (cap) => modele
    ? modele[0] * Math.cos(rad(cap)) + modele[1] * Math.sin(rad(cap)) + modele[2] * Math.cos(rad(2 * cap)) + modele[3] * Math.sin(rad(2 * cap))
    : 0;

  function corriger(brut) {
    // L'erreur dépend de la vraie direction, inconnue : deux passes suffisent à s'en approcher.
    let cap = brut;
    for (let i = 0; i < 2; i++) cap = brut - erreur(cap);
    return cap;
  }

  // t en ms ; gyro et brut en degrés, dans le sens d'une boussole ; null si la mesure manque.
  function mesurer(t, gyro, brut) {
    let cap;
    if (gyro === null) {
      if (brut === null) return;
      cap = norm360(corriger(brut));
    } else {
      const dt = avant ? (t - avant.t) / 1000 : 0;
      if (dt > 2) { decalage = null; vitesse = 0; } // page mise en veille : la référence a pu changer
      else if (dt > 0) vitesse += Math.min(1, dt / 0.2) * (Math.abs(ecart(gyro, avant.gyro)) / dt - vitesse);
      avant = { t, gyro };
      if (brut !== null) {
        if (tour && vitesse < TROP_VITE) tour[Math.floor(gyro / (360 / SECTEURS)) % SECTEURS].push(ecart(brut, gyro));
        const d = ecart(corriger(brut), gyro);
        if (decalage === null) { decalage = d; age = 0; }
        else if (vitesse < LENT) {
          age = Math.min(MEMOIRE, age + dt);
          if (age > 0) decalage += Math.min(1, dt / age) * ecart(d, decalage);
        }
      }
      if (decalage === null) return;
      cap = norm360(gyro + decalage);
    }
    historique.push({ t, cap });
    while (historique[0].t < t - 3000) historique.shift();
  }

  // L'appui fait bouger le téléphone : on garde la moyenne juste avant.
  function viser(t) {
    const utiles = historique.filter((m) => m.t >= t - 450 && m.t <= t - 100);
    if (utiles.length) return moyenne(utiles.map((m) => m.cap));
    // Certains téléphones n'envoient rien tant qu'ils ne bougent pas.
    const dernieres = historique.filter((m) => m.t <= t - 100);
    return (dernieres.pop() ?? historique[historique.length - 1])?.cap ?? null;
  }

  function commencerTour() {
    modele = null;
    decalage = null;
    tour = Array.from({ length: SECTEURS }, () => []);
  }

  const secteursFaits = () => (tour ? tour.map((s) => s.length >= 8) : []);

  // À appeler quand tous les secteurs sont faits. Rend l'erreur maximale corrigée, en degrés.
  function finirTour() {
    const par = tour.map((s) => ecart(moyenne(s), 0));
    const centre = ecart(moyenne(par), 0);
    const ecarts = par.map((d) => ecart(d, centre));
    const somme = (f) => (2 / SECTEURS) * ecarts.reduce((s, e, i) => s + e * f(rad((i + 0.5) * (360 / SECTEURS) + centre)), 0);
    modele = [somme(Math.cos), somme(Math.sin), somme((a) => Math.cos(2 * a)), somme((a) => Math.sin(2 * a))];
    tour = null;
    decalage = centre;
    age = 0;
    return Math.max(...Array.from({ length: 36 }, (_, i) => Math.abs(erreur(i * 10))));
  }

  return {
    mesurer, viser, commencerTour, secteursFaits, finirTour,
    annulerTour() { tour = null; },
    get prete() { return historique.length > 0; },
    get gyroscope() { return avant !== null; },
    get reglee() { return modele !== null; },
    get enTour() { return tour !== null; },
    get tropVite() { return vitesse >= TROP_VITE; },
    get gyro() { return avant?.gyro ?? 0; },
  };
};
if (typeof module !== "undefined") module.exports = creerBoussole;

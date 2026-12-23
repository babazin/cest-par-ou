{
  const $ = (id) => document.getElementById(id);
  const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
  const nombre = (n, d = 0) => n.toLocaleString("fr-FR", { maximumFractionDigits: d });
  const enKm = (km) => (km < 1 ? `${nombre(Math.round(km * 100) * 10)} m` : `${nombre(km, km < 20 ? 1 : 0)} km`);

  let session = SESSIONS[0];
  let position = null;      // { lat, lon, precision } — précision en mètres
  let declinaison = 0;      // écart entre nord magnétique et nord géographique
  let manches = [];
  let index = 0;
  let instantAppui = null;
  let carte = null;

  function montrer(id) {
    for (const e of document.querySelectorAll(".ecran")) e.hidden = e.id !== id;
    scrollTo(0, 0);
  }

  /* ---------- Boussole ---------- */
  const mesures = [];       // { t, cap } des 3 dernières secondes, par rapport au nord magnétique
  let derniere = null;
  let boussoleFiable = true;
  let aPlat = true;

  function surOrientation(e) {
    let cap = null;
    if (typeof e.webkitCompassHeading === "number" && !Number.isNaN(e.webkitCompassHeading)) {
      cap = e.webkitCompassHeading; // iPhone
      boussoleFiable = e.webkitCompassAccuracy >= 0 && e.webkitCompassAccuracy <= 25;
    } else if (e.absolute && e.alpha !== null) {
      cap = Geo.norm360(360 - e.alpha); // Android : alpha tourne dans l'autre sens
    }
    if (cap === null) return;
    const t = performance.now();
    derniere = { t, cap };
    mesures.push(derniere);
    while (mesures[0].t < t - 3000) mesures.shift();
    aPlat = Math.abs(e.beta ?? 0) < 45 && Math.abs(e.gamma ?? 0) < 45;
    if (!$("viser").hidden) {
      $("a-plat").hidden = aPlat;
      $("valider").disabled = !aPlat;
    }
  }

  // L'appui fait bouger le téléphone : on garde la moyenne juste avant.
  function capVise(t) {
    const avant = mesures.filter((m) => m.t >= t - 700 && m.t <= t - 100);
    if (avant.length) return Geo.moyenne(avant.map((m) => m.cap));
    // Certains téléphones n'envoient rien tant qu'ils ne bougent pas.
    const plusTot = mesures.filter((m) => m.t <= t - 100).pop();
    return (plusTot ?? derniere).cap;
  }

  async function demanderBoussole() {
    if (typeof DeviceOrientationEvent === "undefined") return false;
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      try {
        if (await DeviceOrientationEvent.requestPermission() !== "granted") return "refus";
      } catch { return "refus"; }
    }
    // addEventListener ignore un écouteur déjà posé : rejouer ne double rien.
    if ("ondeviceorientationabsolute" in window) addEventListener("deviceorientationabsolute", surOrientation);
    else addEventListener("deviceorientation", surOrientation);
    for (let i = 0; i < 30 && !derniere; i++) await attendre(100);
    return Boolean(derniere);
  }

  /* ---------- Position ---------- */
  function demanderPosition() {
    return new Promise((ok, non) => navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy }),
      non, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }));
  }

  async function chargerDeclinaison() {
    try {
      const m = await import("https://cdn.jsdelivr.net/npm/geomagnetism@0.2.0/+esm");
      declinaison = (m.default ?? m).model(new Date()).point([position.lat, position.lon]).decl;
    } catch { declinaison = 0; } // 1 à 2° en France : jouable sans
  }

  /* ---------- Préparation ---------- */
  function alertePrep(texte) {
    $("alerte-prep").textContent = texte ?? "";
    $("alerte-prep").hidden = !texte;
  }

  async function preparer() {
    if (!isSecureContext) {
      $("erreur").textContent = "La page doit être ouverte en HTTPS pour utiliser la boussole.";
      $("erreur").hidden = false;
      return;
    }
    $("etat-position").textContent = $("etat-boussole").textContent = "Recherche…";
    $("partir").disabled = true;
    $("reessayer").hidden = true;
    alertePrep(null);
    montrer("preparation");

    // La boussole d'abord : l'iPhone n'accepte la demande que juste après l'appui.
    const attenteBoussole = demanderBoussole();
    const attentePosition = demanderPosition().catch((e) => e);
    const [boussole, pos] = await Promise.all([attenteBoussole, attentePosition]);
    const soucis = [];

    if (boussole === true) {
      $("etat-boussole").textContent = boussoleFiable ? "Prête" : "À régler";
      if (!boussoleFiable) soucis.push("La boussole manque de précision : dessine quelques 8 dans l'air, puis recherche à nouveau.");
    } else {
      $("etat-boussole").textContent = boussole === "refus" ? "Refusée" : "Introuvable";
      soucis.push(boussole === "refus"
        ? "L'accès à la boussole est refusé. Sur iPhone, ferme complètement Safari, rouvre la page et accepte la demande. Sur Android, autorise les capteurs de mouvement pour ce site dans les réglages de Chrome."
        : "Aucune boussole détectée. Ouvre cette page sur un téléphone, avec Safari (iPhone) ou Chrome (Android).");
    }

    if (typeof pos.lat === "number") {
      position = pos;
      $("etat-position").textContent = `Trouvée à ${enKm(Math.max(10, pos.precision) / 1000)} près`;
      // Au-delà de 5 % de la distance, l'erreur de position fausse la direction d'environ 3°.
      const proche = Math.min(...session.destinations.map((d) => Geo.distance(pos, d))) * 1000;
      if (pos.precision > proche * 0.05) {
        soucis.push("Ta position n'est pas assez précise pour la destination la plus proche. Active la position exacte pour le navigateur, ou va dehors, puis recherche à nouveau.");
      }
      await chargerDeclinaison();
    } else {
      position = null;
      $("etat-position").textContent = pos.code === 1 ? "Refusée" : "Introuvable";
      soucis.push(pos.code === 1
        ? "L'accès à la position est refusé. Autorise-le pour ce site dans les réglages du navigateur."
        : "Position introuvable. Active la localisation, va dehors, puis recherche à nouveau.");
    }

    alertePrep(soucis.join(" "));
    $("reessayer").hidden = !soucis.length;
    $("partir").disabled = !(boussole === true && position);
  }

  /* ---------- Partie ---------- */
  function melanger(liste) {
    const l = [...liste];
    for (let i = l.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [l[i], l[j]] = [l[j], l[i]];
    }
    return l;
  }

  function partir() {
    navigator.wakeLock?.request("screen").catch(() => {}); // l'écran reste allumé si possible
    manches = melanger(session.destinations).map((destination) => ({ destination }));
    index = 0;
    viser();
  }

  const motLong = (nom) => nom.split(/\s+/).some((mot) => mot.length > 11);

  function viser() {
    $("numero").textContent = `${index + 1} sur ${manches.length}`;
    const { nom, detail } = manches[index].destination;
    $("cible").textContent = nom;
    // Un mot très long (Jayawardenapura) doit tenir sur une ligne.
    $("cible").classList.toggle("long", motLong(nom));
    $("cible-detail").textContent = detail ?? "";
    $("cible-detail").hidden = !detail;
    $("a-plat").hidden = aPlat;
    $("valider").disabled = !aPlat;
    instantAppui = null;
    montrer("viser");
  }

  function valider() {
    if ($("viser").hidden) return;
    const m = manches[index];
    m.vise = Geo.norm360(capVise(instantAppui ?? performance.now()) + declinaison);
    m.juste = Geo.cap(position, m.destination);
    m.km = Geo.distance(position, m.destination);
    m.ecart = Geo.ecart(m.vise, m.juste);
    m.points = Geo.score(m.ecart);
    afficherResultat(m);
  }

  function afficherResultat(m) {
    const { nom } = m.destination;
    const e = Math.round(Math.abs(m.ecart));
    $("res-nom").textContent = nom;
    $("res-nom").classList.toggle("long", motLong(nom));
    $("res-points").textContent = m.points;
    $("res-ecart").textContent = e === 0 ? "Pile dessus !" : `${e}° trop à ${m.ecart > 0 ? "droite" : "gauche"}`;
    const passage = Geo.passage(m.km, m.ecart);
    $("res-detail").textContent = passage === null
      ? `C'est à ${enKm(m.km)}, mais plutôt dans ton dos.`
      : `C'est à ${enKm(m.km)}. En suivant ta flèche, tu passes à ${enKm(passage)} du but.`;
    $("res-angles").textContent = `Ta direction : ${Math.round(m.vise) % 360}°. La bonne : ${Math.round(m.juste) % 360}°.`
      + (m.km > 3000 ? " Le plus court chemin sur le globe paraît courbé sur une carte plate." : "");
    $("suivant").textContent = index + 1 < manches.length ? "Destination suivante" : "Voir mon score";
    montrer("resultat");
    dessinerCarte(m);
  }

  function dessinerCarte(m) {
    carte?.remove();
    carte = null;
    if (typeof L === "undefined") { $("carte").textContent = "Carte indisponible sans réseau."; return; }
    const c = carte = L.map("carte", { zoomControl: false, zoomSnap: 0.25 });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(c);

    const bonne = Geo.ligne(position, m.juste, m.km);
    const mienne = Geo.ligne(position, m.vise, m.km);
    c.fitBounds(L.latLngBounds([...bonne, ...mienne]), { padding: [44, 44], animate: false });

    const boutBon = bonne[bonne.length - 1], boutMien = mienne[mienne.length - 1];
    const bonEnHaut = boutBon[0] >= boutMien[0];
    const tracer = (pts, couleur, texte, classe, enHaut) => {
      L.polyline(pts, { color: "#fff", weight: 9, opacity: 0.9, interactive: false }).addTo(c);
      L.polyline(pts, { color: couleur, weight: 5, interactive: false }).addTo(c);
      const span = document.createElement("span");
      span.textContent = texte;
      const bout = L.circleMarker(pts[pts.length - 1], { radius: 7, color: "#fff", weight: 3, fillColor: couleur, fillOpacity: 1, interactive: false })
        .bindTooltip(span, { permanent: true, direction: enHaut ? "top" : "bottom", offset: [0, enHaut ? -8 : 8], className: `etiquette ${classe}` }).addTo(c);
      // Décale l'étiquette si elle dépasse du bord de la carte.
      const x = c.latLngToContainerPoint(bout.getLatLng()).x;
      const demi = bout.getTooltip().getElement().offsetWidth / 2 + 6;
      const dx = Math.max(demi - x, Math.min(0, c.getSize().x - demi - x));
      if (dx) { bout.getTooltip().options.offset = [dx, enHaut ? -8 : 8]; bout.getTooltip().update(); }
    };
    const depart = () => L.circleMarker([position.lat, position.lon],
      { radius: 8, color: "#0a1a33", weight: 4, fillColor: "#fff", fillOpacity: 1, interactive: false }).addTo(c);

    tracer(mienne, "#e8420c", "Ta flèche", "moi", !bonEnHaut);
    depart();
    // La bonne réponse arrive juste après, pour le suspense.
    setTimeout(() => {
      if (carte !== c) return;
      tracer(bonne, "#0b4aa2", m.destination.nom, "but", bonEnHaut);
      depart();
    }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700);
  }

  function suivant() {
    index += 1;
    if (index < manches.length) viser(); else terminer();
  }

  function terminer() {
    $("sur").textContent = `sur ${manches.length * 100}`;
    $("total").textContent = manches.reduce((s, m) => s + m.points, 0);
    $("total").classList.toggle("mille", $("total").textContent.length > 3);
    // Toujours l'ordre de la session, pour comparer deux téléphones ligne par ligne.
    $("recap").replaceChildren(...session.destinations.map((d) => {
      const m = manches.find((x) => x.destination === d);
      const li = document.createElement("li");
      for (const [balise, texte] of [["span", d.nom], ["span", `${Math.round(Math.abs(m.ecart))}°`], ["b", m.points]]) {
        const el = document.createElement(balise);
        el.textContent = texte;
        li.append(el);
      }
      return li;
    }));
    montrer("fin");
  }

  /* ---------- Démarrage ---------- */
  function afficherChoix() {
    $("nombre").textContent = session.destinations.length;
    $("choix").hidden = SESSIONS.length < 2;
    $("choix").replaceChildren(...SESSIONS.map((s) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = s.nom;
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(s === session));
      b.addEventListener("click", () => { session = s; afficherChoix(); });
      return b;
    }));
  }

  afficherChoix();
  $("commencer").addEventListener("click", preparer);
  $("reessayer").addEventListener("click", preparer);
  $("partir").addEventListener("click", partir);
  $("valider").addEventListener("pointerdown", () => { instantAppui = performance.now(); });
  $("valider").addEventListener("click", valider);
  $("suivant").addEventListener("click", suivant);
  $("rejouer").addEventListener("click", () => montrer("accueil"));
}

{
  const $ = (id) => document.getElementById(id);
  const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
  const nombre = (n, d = 0) => n.toLocaleString("fr-FR", { maximumFractionDigits: d });
  const enKm = (km) => (km < 1 ? `${nombre(Math.round(km * 100) * 10)} m` : `${nombre(km, km < 20 ? 1 : 0)} km`);

  let sessions = [...SESSIONS];
  let session = sessions[0];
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
  const boussole = creerBoussole(Geo);
  let precisionBoussole = null; // en degrés, annoncée par l'iPhone seulement
  let brutAndroid = null;       // { t, cap } : dernière boussole reçue à part du gyroscope
  let relatifVu = -Infinity;
  let mesuresVues = false;
  let aPlat = true;
  let regleeA = -Infinity;

  // alpha tourne dans l'autre sens qu'une boussole.
  const sensBoussole = (alpha) => (alpha === null || alpha === undefined ? null : Geo.norm360(360 - alpha));

  function surOrientation(e) {
    const t = performance.now();
    mesuresVues = true;
    aPlat = Math.abs(e.beta ?? 0) < 45 && Math.abs(e.gamma ?? 0) < 45;
    if (typeof e.webkitCompassHeading === "number") {
      // iPhone : gyroscope et boussole arrivent ensemble. Sans mesure valable, Safari annonce
      // 0° avec une précision négative : ce n'est pas le nord.
      const valable = e.webkitCompassAccuracy >= 0 && !Number.isNaN(e.webkitCompassHeading);
      precisionBoussole = valable ? e.webkitCompassAccuracy : null;
      boussole.mesurer(t, sensBoussole(e.alpha), valable && aPlat ? e.webkitCompassHeading : null);
    } else if (e.absolute) {
      const cap = sensBoussole(e.alpha);
      if (cap === null) return;
      brutAndroid = { t, cap };
      if (t - relatifVu > 500) boussole.mesurer(t, null, cap); // pas de gyroscope
    } else if (e.alpha !== null) {
      relatifVu = t;
      const recent = brutAndroid && t - brutAndroid.t < 1000 && aPlat;
      boussole.mesurer(t, sensBoussole(e.alpha), recent ? brutAndroid.cap : null);
    }
    if (!$("viser").hidden) {
      $("a-plat").hidden = aPlat;
      $("valider").disabled = !aPlat;
    }
    if (!$("reglage").hidden) suivreTour();
  }

  // Le cap est celui du haut du téléphone. Si l'écran a pivoté, la flèche affichée
  // ne pointe plus vers ce haut : on ajoute l'angle de l'écran.
  const angleEcran = () => window.orientation ?? screen.orientation?.angle ?? 0;
  const capVise = (t) => Geo.norm360(boussole.viser(t) + angleEcran());

  async function demanderBoussole() {
    if (typeof DeviceOrientationEvent === "undefined") return "absente";
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      try {
        if (await DeviceOrientationEvent.requestPermission() !== "granted") return "refus";
      } catch { return "refus"; }
    }
    // addEventListener ignore un écouteur déjà posé : rejouer ne double rien.
    addEventListener("deviceorientation", surOrientation);
    if ("ondeviceorientationabsolute" in window) addEventListener("deviceorientationabsolute", surOrientation);
    for (let i = 0; i < 50 && !boussole.prete; i++) await attendre(100);
    return boussole.prete ? "prete" : mesuresVues ? "muette" : "absente";
  }

  /* ---------- Réglage : un tour sur soi-même ---------- */
  function regler() {
    // Sans gyroscope, le tour n'apporte rien. Un réglage récent reste bon.
    if (!boussole.gyroscope || performance.now() - regleeA < 10 * 60000) return partir();
    boussole.commencerTour();
    $("lancer").disabled = true;
    $("passer").textContent = "Passer";
    $("info-tour").textContent = "Le jeu mesure les erreurs de ta boussole dans chaque direction pour les corriger.";
    montrer("reglage");
    suivreTour();
  }

  function suivreTour() {
    $("cadran").style.transform = `rotate(${-boussole.gyro}deg)`;
    if (!boussole.enTour) return;
    const faits = boussole.secteursFaits();
    faits.forEach((fait, i) => $("cadran").children[i].classList.toggle("fait", fait));
    const n = faits.filter(Boolean).length;
    $("avance").textContent = `${Math.round((100 * n) / faits.length)} %`;
    $("alerte-tour").hidden = aPlat && !boussole.tropVite;
    $("alerte-tour").textContent = aPlat ? "Plus lentement" : "Remets le téléphone à plat";
    if (n < faits.length) return;
    const corrigee = Math.round(boussole.finirTour());
    regleeA = performance.now();
    $("alerte-tour").hidden = corrigee <= 30;
    $("alerte-tour").textContent = "Ta boussole est très perturbée. Éloigne-toi du métal, retire la coque, puis recommence.";
    $("info-tour").textContent = `Boussole réglée. Le jeu corrige des erreurs allant jusqu'à ${corrigee}°.`;
    $("lancer").disabled = false;
    $("passer").textContent = "Refaire le tour";
  }

  function passerOuRefaire() {
    if (boussole.enTour) { boussole.annulerTour(); return partir(); }
    regleeA = -Infinity;
    regler();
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
    const [etat, pos] = await Promise.all([attenteBoussole, attentePosition]);
    const soucis = [];

    if (etat === "prete") {
      const p = precisionBoussole === null ? "" : `, à ${Math.round(precisionBoussole)}° près`;
      $("etat-boussole").textContent = `Prête${p}`;
      if (precisionBoussole > 25) soucis.push("La boussole manque de précision : éloigne-toi du métal, dessine quelques 8 dans l'air, puis recherche à nouveau.");
    } else if (etat === "muette") {
      $("etat-boussole").textContent = "À régler";
      soucis.push("Le téléphone ne trouve pas encore le nord. Dessine quelques 8 dans l'air, puis recherche à nouveau. Sur iPhone, vérifie aussi que « Étalonnage boussole » est activé dans Réglages, Confidentialité et sécurité, Service de localisation, Services système.");
    } else {
      $("etat-boussole").textContent = etat === "refus" ? "Refusée" : "Introuvable";
      soucis.push(etat === "refus"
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
    $("partir").disabled = !(etat === "prete" && position);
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
      + (precisionBoussole === null ? "" : ` Boussole annoncée à ${Math.round(precisionBoussole)}° près.`)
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
      for (const [balise, texte] of [["span", [d.nom, d.detail].filter(Boolean).join(" ")], ["span", `${Math.round(Math.abs(m.ecart))}°`], ["b", m.points]]) {
        const el = document.createElement(balise);
        el.textContent = texte;
        li.append(el);
      }
      return li;
    }));
    montrer("fin");
  }

  /* ---------- Création d'une session ---------- */
  const MODES = [
    { id: "melange", nom: "Mélange", info: "Moitié villes de France, moitié capitales du monde." },
    { id: "france", nom: "France", info: "Des préfectures et sous-préfectures, avec leur département." },
    { id: "monde", nom: "Monde", info: "Des capitales, avec leur pays." },
  ];
  let choisies = [], nb = 10, mode = "melange";
  let rechercheEnCours = null, minuterie = null;

  function bouton(texte, action, aria) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = texte;
    if (aria) b.setAttribute("aria-label", aria);
    b.addEventListener("click", action);
    return b;
  }

  function info(texte) {
    $("info-recherche").textContent = texte ?? "";
    $("info-recherche").hidden = !texte;
  }

  function afficherCreation() {
    nb = Math.max(nb, choisies.length);
    $("nb").textContent = nb;
    $("moins").disabled = nb <= Math.max(Session.MIN, choisies.length);
    $("plus").disabled = nb >= Session.MAX;
    $("choisies").hidden = !choisies.length;
    $("choisies").replaceChildren(...choisies.map((v) => {
      const li = document.createElement("li");
      const nom = document.createElement("span");
      nom.textContent = `${v.nom} ${v.detail}`;
      li.append(nom, bouton("×", () => { choisies = choisies.filter((x) => x !== v); info(null); afficherCreation(); }, `Retirer ${v.nom}`));
      return li;
    }));
    const reste = nb - choisies.length;
    $("surprises").hidden = reste === 0;
    $("nb-surprises").textContent = reste > 1 ? `+ ${reste} villes surprises` : "+ 1 ville surprise";
    $("modes").replaceChildren(...MODES.map((m) => {
      const b = bouton(m.nom, () => { mode = m.id; afficherCreation(); });
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(m.id === mode));
      return b;
    }));
    $("info-mode").textContent = MODES.find((m) => m.id === mode).info;
  }

  function viderRecherche() {
    clearTimeout(minuterie);
    rechercheEnCours?.abort();
    $("ville").value = "";
    $("propositions").hidden = true;
    info(null);
  }

  function ajouter(v) {
    if (choisies.length >= Session.MAX) return info(`${Session.MAX} destinations au maximum.`);
    if (choisies.some((x) => Geo.distance(x, v) < 1)) return info(`${v.nom} est déjà dans ta liste.`);
    choisies.push(v);
    viderRecherche();
    afficherCreation();
  }

  async function lire(url, signal) {
    const r = await fetch(url, { signal });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }

  async function chercherFrance(q, signal) {
    const liste = await lire(`https://geo.api.gouv.fr/communes?nom=${encodeURIComponent(q)}&fields=nom,departement,mairie,centre,population&boost=population&limit=8`, signal);
    return liste.filter((c) => c.mairie || c.centre).map((c) => {
      const [lon, lat] = (c.mairie ?? c.centre).coordinates;
      return { nom: c.nom, detail: `(${c.departement?.nom ?? "France"})`, lat, lon, population: c.population ?? 0, france: true };
    });
  }

  async function chercherMonde(q, signal) {
    const { results = [] } = await lire(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=20&language=fr`, signal);
    const villes = results.filter((r) => /^PPL/.test(r.feature_code) && r.country_code !== "FR");
    return villes.map((r) => {
      // La région n'est utile que si le pays a plusieurs villes de ce nom.
      const homonyme = villes.some((x) => x !== r && x.country_code === r.country_code && Session.simple(x.name) === Session.simple(r.name));
      const pays = r.country ?? r.country_code ?? "";
      return { nom: r.name, detail: `(${homonyme && r.admin1 ? `${r.admin1}, ${pays}` : pays})`, lat: r.latitude, lon: r.longitude, population: r.population ?? 0 };
    });
  }

  // La liste intégrée répond tout de suite ; chaque service complète quand il arrive.
  async function chercher(q) {
    rechercheEnCours?.abort();
    const controle = rechercheEnCours = new AbortController();
    const delai = setTimeout(() => controle.abort("delai"), 10000);
    const depassee = () => rechercheEnCours !== controle || (controle.signal.aborted && controle.signal.reason !== "delai");
    const cle = Session.simple(q);
    const trouvees = [];

    const integrer = (villes) => {
      for (const v of villes) {
        const base = Session.connue(v);
        const deja = trouvees.find((x) => Session.simple(x.nom) === Session.simple(v.nom) && Geo.distance(x, v) < 15);
        if (deja) deja.population = Math.max(deja.population, v.population);
        else trouvees.push(base ? { ...base, population: v.population } : v);
      }
      const rang = (v) => { const n = Session.simple(v.nom); return n === cle ? 0 : n.startsWith(cle) ? 1 : 2; };
      // À nom égal, les grandes villes d'abord, avec un avantage à la France.
      const poids = (v) => v.population * (v.france || v.id?.length === 5 ? 20 : 1);
      trouvees.sort((a, b) => rang(a) - rang(b) || poids(b) - poids(a));
      $("propositions").replaceChildren(...trouvees.slice(0, 6).map((v) => {
        const li = document.createElement("li");
        const b = bouton("", () => ajouter(v));
        const precision = document.createElement("small");
        precision.textContent = v.detail;
        b.append(v.nom, " ", precision);
        li.append(b);
        return li;
      }));
      $("propositions").hidden = !trouvees.length;
    };

    integrer(Session.toutes.filter((v) => Session.simple(v.nom).startsWith(cle)).map((v) => ({ ...v, population: 100000 })));
    info("Recherche…");
    const reponses = await Promise.allSettled([chercherFrance, chercherMonde].map(async (service) => {
      const villes = await service(q, controle.signal);
      if (!depassee()) integrer(villes);
    }));
    clearTimeout(delai);
    if (depassee()) return;
    const pannes = reponses.filter((r) => r.status === "rejected").length;
    if (pannes) info("Recherche en ligne incomplète : vérifie ta connexion et réessaie.");
    else info(trouvees.length ? null : "Aucune ville trouvée avec ce nom.");
  }

  function saisie() {
    clearTimeout(minuterie);
    const q = $("ville").value.trim();
    if (q.length < 2) { rechercheEnCours?.abort(); $("propositions").hidden = true; info(null); return; }
    minuterie = setTimeout(() => chercher(q), 300);
  }

  function creer() {
    const surprises = Session.hasard(nb - choisies.length, mode, choisies);
    ouvrirPartagee([...choisies, ...surprises], surprises.length);
    choisies = [];
    nb = 10;
    viderRecherche();
    partager();
  }

  /* ---------- Partage ---------- */
  // Le code reste dans l'adresse de la page : un rechargement ne perd pas la session.
  function ouvrirPartagee(destinations, surprises) {
    const code = Session.coder(destinations);
    session = { id: "partagee", nom: "Session partagée", destinations, code, surprises };
    sessions = [session, ...SESSIONS];
    history.replaceState(null, "", `#s-${code}`);
    afficherChoix();
  }

  const lien = () => location.href.split("#")[0] + (session.code ? `#s-${session.code}` : "");

  function charger(src) {
    return new Promise((ok, non) => {
      const s = document.createElement("script");
      s.src = src; s.onload = ok; s.onerror = non;
      document.head.append(s);
    });
  }

  async function partager() {
    const n = session.destinations.length;
    $("titre-partage").textContent = session.surprises === undefined ? `Inviter : ${n} destinations` : "Ta session est prête";
    $("info-partage").textContent = [
      session.surprises ? `${n} destinations, dont ${session.surprises} surprise${session.surprises > 1 ? "s" : ""}.` : `${n} destinations.`,
      session.code ? "Garde le lien : la session n'est enregistrée nulle part ailleurs." : "",
    ].join(" ");
    $("envoyer").textContent = navigator.share ? "Envoyer le lien" : "Copier le lien";
    $("qr").replaceChildren();
    montrer("partage");
    try {
      if (typeof qrcode === "undefined") await charger("https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js");
      const q = qrcode(0, "L");
      q.addData(lien());
      q.make();
      const img = new Image();
      img.alt = "QR code de la session";
      img.src = "data:image/svg+xml," + encodeURIComponent(q.createSvgTag({ cellSize: 4, margin: 16, scalable: true }));
      $("qr").replaceChildren(img);
    } catch { $("qr").textContent = "QR code indisponible sans réseau. Envoie plutôt le lien."; }
  }

  async function envoyer() {
    if (navigator.share) {
      try { await navigator.share({ title: "C'est par où ?", url: lien() }); return; }
      catch (e) { if (e.name === "AbortError") return; } // le joueur a fermé le menu
    }
    try {
      await navigator.clipboard.writeText(lien());
      $("envoyer").textContent = "Lien copié";
    } catch { $("info-partage").textContent = lien(); }
  }

  function lireAdresse() {
    if (!location.hash.startsWith("#s-")) return;
    const destinations = Session.decoder(location.hash.slice(3));
    if (destinations) return ouvrirPartagee(destinations);
    $("erreur").textContent = "Ce lien de session est incomplet. Demande au créateur de te le renvoyer, ou scanne son QR code.";
    $("erreur").hidden = false;
  }

  /* ---------- Démarrage ---------- */
  function afficherChoix() {
    $("nombre").textContent = session.destinations.length;
    $("choix").hidden = sessions.length < 2;
    $("choix").replaceChildren(...sessions.map((s) => {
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
  lireAdresse();
  addEventListener("hashchange", () => location.reload()); // un autre lien ouvert dans le même onglet
  $("creer").addEventListener("click", () => { afficherCreation(); montrer("creation"); });
  $("inviter").addEventListener("click", partager);
  $("moins").addEventListener("click", () => { nb -= 1; afficherCreation(); });
  $("plus").addEventListener("click", () => { nb += 1; afficherCreation(); });
  $("ville").addEventListener("input", saisie);
  $("terminer-creation").addEventListener("click", creer);
  $("annuler").addEventListener("click", () => montrer("accueil"));
  $("jouer").addEventListener("click", () => montrer("accueil"));
  $("envoyer").addEventListener("click", envoyer);
  $("commencer").addEventListener("click", preparer);
  $("reessayer").addEventListener("click", preparer);
  $("partir").addEventListener("click", regler);
  $("lancer").addEventListener("click", partir);
  $("passer").addEventListener("click", passerOuRefaire);
  $("cadran").replaceChildren(...Array.from({ length: 12 }, (_, i) => {
    const s = document.createElement("i");
    s.style.transform = `rotate(${i * 30 + 15}deg)`;
    return s;
  }));
  $("valider").addEventListener("pointerdown", () => { instantAppui = performance.now(); });
  $("valider").addEventListener("click", valider);
  $("suivant").addEventListener("click", suivant);
  $("rejouer").addEventListener("click", () => montrer("accueil"));
}

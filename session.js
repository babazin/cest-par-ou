// Composition d'une session et codage dans un lien. Aucun accès à la page ici.
// Une session créée n'est enregistrée nulle part : elle tient entière dans son lien.
const Session = (() => {
  const geo = typeof module !== "undefined" ? require("./geo.js") : Geo;
  const villes = typeof module !== "undefined" ? require("./villes.js").VILLES : VILLES;
  const MIN = 5, MAX = 20;

  const lieu = ([id, nom, precision, lat, lon]) => ({ id, nom, detail: `(${precision})`, lat, lon });
  const monde = villes.monde.map(lieu);
  // Paris est à la fois une capitale et une préfecture.
  const france = [...villes.france.map(lieu), monde.find((v) => v.id === "FR")];
  const parId = new Map([...monde, ...france].map((v) => [v.id, v]));

  // Sans accents, tirets ni majuscules, pour comparer des noms.
  const simple = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  // Même nom ou presque au même endroit : ce serait la même question, ou une question ambiguë.
  const doublon = (a, b) => simple(a.nom) === simple(b.nom) || geo.distance(a, b) < 5;

  function tirer(liste) {
    return liste[Math.floor(Math.random() * liste.length)];
  }

  // Tire n villes. mode : "france", "monde" ou "melange" (moitié-moitié).
  function hasard(n, mode, dejaPris) {
    const tirees = [];
    let quotaFrance = mode === "france" ? n : mode === "monde" ? 0 : Math.floor(n / 2) + (n % 2 && Math.random() < 0.5 ? 1 : 0);
    while (tirees.length < n) {
      const source = quotaFrance > 0 ? france : monde;
      const v = tirer(source);
      if ([...dejaPris, ...tirees].some((p) => doublon(p, v))) continue;
      tirees.push(v);
      quotaFrance -= 1;
    }
    return tirees;
  }

  const propre = (s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 60);

  // Une ville connue tient dans son identifiant ; une autre donne nom, précision et coordonnées.
  function coder(destinations) {
    const lignes = destinations.map((d) => d.id && parId.has(d.id) ? d.id
      : [propre(d.nom), propre(d.detail), d.lat.toFixed(4), d.lon.toFixed(4)].join("\t"));
    // Le « . » final permet de repérer un lien coupé.
    const octets = new TextEncoder().encode(["1", ...lignes, "."].join("\n"));
    return btoa(String.fromCharCode(...octets)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  // Rend les destinations, ou null si le lien est abîmé.
  function decoder(code) {
    try {
      const brut = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
      const lignes = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(brut, (c) => c.charCodeAt(0))).split("\n");
      if (lignes.shift() !== "1" || lignes.pop() !== ".") return null;
      if (lignes.length < MIN || lignes.length > MAX) return null;
      const destinations = lignes.map((l) => {
        if (!l.includes("\t")) return parId.get(l);
        const [nom, detail, lat, lon] = l.split("\t");
        const d = { nom: propre(nom), detail: propre(detail), lat: parseFloat(lat), lon: parseFloat(lon) };
        return d.nom && Math.abs(d.lat) <= 90 && Math.abs(d.lon) <= 180 ? d : undefined;
      });
      return destinations.every(Boolean) ? destinations : null;
    } catch { return null; }
  }

  // Si une ville trouvée en ligne est déjà dans la liste, on garde celle de la liste.
  const connue = (v) => [...parId.values()].find((x) => simple(x.nom) === simple(v.nom) && geo.distance(x, v) < 15);

  return { MIN, MAX, simple, doublon, hasard, coder, decoder, connue, toutes: [...parId.values()] };
})();
if (typeof module !== "undefined") module.exports = Session;

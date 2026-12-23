// Les sessions du jeu. Pour en ajouter une : copier un bloc { ... } et changer
// l'id, le nom et les destinations. L'ordre ci-dessous est celui du récapitulatif ;
// pendant la partie, chaque téléphone mélange l'ordre. Le nombre de lieux est libre.
// « detail » est facultatif : il s'affiche en petit sous le nom.
// Astuce : dans Google Maps, un appui long sur un lieu donne « lat, lon ».
const SESSIONS = [
  {
    id: "test",
    nom: "Session test",
    destinations: [
      { nom: "Paris", lat: 48.8564, lon: 2.3525 },                      // Hôtel de Ville
      { nom: "Marseille", lat: 43.2965, lon: 5.3698 },                  // Hôtel de Ville, Vieux-Port
      { nom: "Foix, en Ariège", lat: 42.9641, lon: 1.6054 },            // mairie
      { nom: "Pékin", lat: 39.9027, lon: 116.3914 },                    // place Tian'anmen
      { nom: "Mairie de Vieux-Boucau", lat: 43.7859, lon: -1.4011 },
      { nom: "Boîte de nuit Le Traouc", lat: 43.72974, lon: -1.41177 }, // Seignosse
      { nom: "Brighton", detail: "en Angleterre", lat: 50.8207, lon: -0.1401 },   // Town Hall
      { nom: "Los Angeles", lat: 34.0537, lon: -118.2429 },             // City Hall
      { nom: "Sri Jayawardenapura Kotte", detail: "capitale du Sri Lanka", lat: 6.8867, lon: 79.9187 }, // Parlement
      { nom: "Buenos Aires", lat: -34.6037, lon: -58.3816 },           // Obélisque
      { nom: "Lloret de Mar", lat: 41.6986, lon: 2.8476 },             // mairie
      { nom: "Lupiac", detail: "(Lieu de mes 30 ans)", lat: 43.6821, lon: 0.1815 }, // mairie, Gers
    ],
  },
];
if (typeof module !== "undefined") module.exports = { SESSIONS };

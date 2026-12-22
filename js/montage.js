// Page Montage : vidéo du timelapse et tableau « quelle pièce, quel procédé »,
// remplis depuis donnees/site.json et donnees/pieces.json.

import { version, surVersion } from "./version.js";
import { chargerJSON, texte, video, revelerAuDefilement, avis } from "./commun.js";

const COULEURS = { laser: "#b98a4a", impression: "#5d6b80", achete: "#2b3240", manuel: "#3b6fb0" };
const PROCEDES = { laser: "Découpe laser", impression: "Impression 3D", achete: "Du commerce", manuel: "À la main" };
const ORDRE = ["laser", "impression", "manuel", "achete"];

async function afficher() {
  const v = version();
  const [site, fiches] = await Promise.all([chargerJSON("donnees/site.json"), chargerJSON(`donnees/${v}/pieces.json`)]);
  if (v !== version()) {
    return;
  }
  video(document.querySelector("#timelapse"), site.timelapse_youtube[v], "Timelapse du montage de la " + v.toUpperCase());

  const lignes = Object.entries(fiches)
    .filter(([cle]) => !cle.startsWith("_"))
    .sort(([, a], [, b]) => ORDRE.indexOf(a.procede) - ORDRE.indexOf(b.procede));
  document.querySelector("#table-pieces").replaceChildren(...lignes.map(([, f]) => {
    const tr = document.createElement("tr");
    const pastille = Object.assign(document.createElement("span"), { className: "pastille", textContent: PROCEDES[f.procede] });
    pastille.style.setProperty("--c", COULEURS[f.procede]);
    for (const contenu of [texte(f.titre), pastille, texte(f.materiau), texte(f.pourquoi)]) {
      const td = document.createElement("td");
      td.append(contenu);
      tr.append(td);
    }
    return tr;
  }));
  revelerAuDefilement();
}

function signaler(erreur) {
  console.error(erreur);
  avis("Les données n'ont pas pu être chargées. Le site doit être servi par un serveur web (voir le README).");
}

surVersion(() => afficher().catch(signaler));
afficher().catch(signaler);

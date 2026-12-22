// Page Essais en vol : une carte par vol de donnees/vols.json, avec sa vidéo et son RETEX.

import { version, surVersion } from "./version.js";
import { chargerJSON, texte, video, revelerAuDefilement, avis } from "./commun.js";

const STATUTS = { prevu: "Prévu", reussi: "Réussi", echec: "Échec", partiel: "Partiel" };

function element(balise, classe, contenu) {
  const e = document.createElement(balise);
  if (classe) {
    e.className = classe;
  }
  if (contenu !== undefined) {
    e.append(texte(contenu));
  }
  return e;
}

async function afficher() {
  const v = version();
  const { vols } = await chargerJSON(`donnees/${v}/vols.json`);
  if (v !== version()) {
    return;
  }
  const conteneur = document.querySelector("#vols");
  conteneur.replaceChildren();
  vols.forEach((vol, i) => {
    const carte = element("article", "vol");
    const lecteur = element("div");
    video(lecteur, vol.youtube, vol.titre);

    const infos = element("div");
    const entete = element("div", "vol-entete");
    entete.append(element("h2", "", `Vol ${i + 1} · ${vol.titre}`));
    entete.append(element("span", `statut statut-${vol.statut}`, STATUTS[vol.statut] ?? vol.statut));
    infos.append(entete);

    const dl = element("dl", "");
    dl.style.cssText = "display:grid;grid-template-columns:auto 1fr;gap:.3rem 1rem;margin:0 0 1rem";
    for (const [cle, nom] of [["date", "Date"], ["lieu", "Lieu"], ["conditions", "Conditions"], ["configuration", "Configuration"]]) {
      dl.append(element("dt", "doux", nom), element("dd", "", vol[cle]));
    }
    dl.querySelectorAll("dd").forEach((dd) => { dd.style.margin = 0; });
    infos.append(dl);
    if (vol.objectif) {
      infos.append(element("p", "", vol.objectif));
    }

    const retex = element("div", "retex");
    for (const [cle, nom] of [["constat", "Constat"], ["cause", "Cause"], ["correction", "Correction"]]) {
      const bloc = element("div");
      bloc.append(element("h4", "", nom), element("p", "", vol.retex?.[cle] ?? ""));
      retex.append(bloc);
    }
    infos.append(element("h3", "", "Retour d'expérience"), retex);

    carte.append(lecteur, infos);
    conteneur.append(carte);
  });
  revelerAuDefilement();
}

function signaler(erreur) {
  console.error(erreur);
  avis("Les données n'ont pas pu être chargées. Le site doit être servi par un serveur web (voir le README).");
}

surVersion(() => afficher().catch(signaler));
afficher().catch(signaler);

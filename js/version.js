// Version de l'avion affichée (V1 ou V2) : deux boutons présents sur toutes les pages.
// Le choix vient de l'adresse (?v=v1), sinon de la dernière visite, sinon c'est la V2.
// La page réagit à l'évènement « version » ; le CSS cache les blocs .pour-v1 / .pour-v2.

const VERSIONS = ["v1", "v2"];
const CLE = "aile-version";

function lire() {
  const adresse = new URLSearchParams(location.search).get("v");
  let memoire = null;
  try {
    memoire = localStorage.getItem(CLE);
  } catch { /* stockage refusé : tant pis pour la mémoire */ }
  return [adresse, memoire].find((v) => VERSIONS.includes(v)) ?? "v2";
}

let actuelle = lire();
document.documentElement.dataset.version = actuelle;

export function version() {
  return actuelle;
}

export function surVersion(action) {
  document.addEventListener("version", () => action(actuelle));
}

const boutons = VERSIONS.map((v) => {
  const bouton = document.createElement("button");
  bouton.type = "button";
  bouton.textContent = v.toUpperCase();
  bouton.setAttribute("aria-label", "Afficher la " + v.toUpperCase());
  bouton.addEventListener("click", () => choisir(v));
  return bouton;
});

function marquer() {
  boutons.forEach((b, i) => b.setAttribute("aria-pressed", VERSIONS[i] === actuelle));
}

function choisir(v) {
  if (v === actuelle) {
    return;
  }
  actuelle = v;
  document.documentElement.dataset.version = v;
  try {
    localStorage.setItem(CLE, v);
  } catch { /* idem */ }
  const adresse = new URL(location.href);
  adresse.searchParams.set("v", v);
  history.replaceState(null, "", adresse);
  marquer();
  document.dispatchEvent(new Event("version"));
}

const groupe = document.createElement("div");
groupe.className = "choix-version";
groupe.setAttribute("role", "group");
groupe.setAttribute("aria-label", "Version de l'avion");
groupe.append(...boutons);
marquer();
document.body.append(groupe);

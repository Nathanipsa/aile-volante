// Chargement du modèle et des données des pièces, partagé par l'accueil et la fenêtre
// de fabrication. Le modèle est en mm, repère three.js (x vers la droite de l'avion,
// y en haut, z vers l'arrière) : voir outils/preparer_modele.py.

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { chargerJSON } from "./commun.js";

const ANGLE_ARETE = THREE.MathUtils.degToRad(35); // au-delà, l'arête reste vive

export const COULEURS = {
  imprime: 0xece9e2,
  nervure: 0xd8b27a,
  longeron: 0x23262c,
  carte: 0x2f7d5a,
  batterie: 0x3159a8,
  servo: 0x2a2d33,
  module: 0x4a5262,
  piece: 0x8a8f99,
  film: 0xa9c8ff,
};

// Famille de la pièce = clé de sa fiche dans donnees/pieces.json.
export function famille(nom) {
  if (nom === "corps_central") {
    return nom;
  }
  return nom.replace(/\d+$/, "").split("_")[0];
}

export function libelle(nom, fiches) {
  const fiche = fiches[famille(nom)];
  let titre = fiche ? fiche.titre : nom;
  const cote = nom.match(/_([dg])\d*$/);
  const rang = nom.match(/(\d+)$/);
  if (famille(nom) === "nervure" && rang) {
    titre = "Nervure " + rang[1];
  } else if (["Nervures", "Longerons"].includes(titre)) {
    titre = titre.slice(0, -1);
  }
  if (cote) {
    titre += cote[1] === "d" ? " droite" : " gauche";
  }
  return titre;
}

export function materiau(nom, categorie) {
  const f = famille(nom);
  const couleur = COULEURS[f] ?? COULEURS[categorie] ?? COULEURS.imprime;
  if (categorie === "film") {
    return new THREE.MeshStandardMaterial({
      color: couleur, transparent: true, opacity: 0.45, roughness: 0.3,
      side: THREE.DoubleSide, depthWrite: false,
    });
  }
  return new THREE.MeshStandardMaterial({
    color: couleur,
    roughness: f === "longeron" ? 0.35 : categorie === "nervure" ? 0.85 : 0.6,
    metalness: f === "longeron" ? 0.3 : 0,
    // Les quelques pièces de la CAO qui ne sont que des surfaces restent visibles des deux côtés.
    side: THREE.DoubleSide,
  });
}

let promesse = null;

export function chargerModele() {
  promesse ??= Promise.all([
    new GLTFLoader().loadAsync("assets/modele/avion.glb"),
    chargerJSON("assets/modele/pieces.json"),
    chargerJSON("assets/modele/trajectoires.json"),
    chargerJSON("donnees/pieces.json"),
  ]).then(([gltf, pieces, trajectoires, fiches]) => {
    const meshes = new Map();
    gltf.scene.traverse((objet) => {
      if (objet.isMesh) {
        objet.geometry = toCreasedNormals(objet.geometry, ANGLE_ARETE);
        objet.name = objet.name || objet.parent.name;
        meshes.set(objet.name, objet);
      }
    });
    return { meshes, pieces, trajectoires, fiches };
  });
  return promesse;
}

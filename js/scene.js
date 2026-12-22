// Accueil : l'avion tourne seul et se manipule à la souris (rotation libre sur les trois
// axes) ; en descendant, la scène reste collée à l'écran et l'avion s'éclate pièce par
// pièce. Une fois éclaté, chaque pièce s'ouvre au clic sur sa fabrication.

import * as THREE from "three";
import { mouvementReduit, avis } from "./commun.js";
import { version, surVersion } from "./version.js";
import { chargerModele, materiau, libelle, famille } from "./modele.js";
import { ouvrirFabrication } from "./fabrication.js";

const section = document.querySelector(".scene");
const canvas = document.querySelector("#vue-avion");
const etiquette = document.querySelector(".etiquette");
const texteHeros = document.querySelector(".scene-heros");
const texteEclate = document.querySelector(".scene-eclate");
const indice = document.querySelector(".indice-defiler");

const ATTENTE_AUTO = 3000;     // ms sans interaction avant que l'avion se remette à tourner
const VITESSE_AUTO = 0.35;     // rad/s
const SENSIBILITE = 0.008;     // rad par pixel de glissé
const SEUIL_CLIC = 6;          // px : au-delà, c'est un glissé et pas un clic

function smoothstep(a, b, x) {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

function webglDisponible() {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

async function listeDeSecours() {
  document.documentElement.classList.add("sans-3d");
  const liste = document.querySelector(".liste-pieces");
  try {
    const { pieces, fiches, meshes } = await chargerModele();
    liste.replaceChildren();
    for (const nom of Object.keys(pieces).sort()) {
      const li = document.createElement("li");
      const bouton = document.createElement("button");
      bouton.textContent = libelle(nom, fiches);
      bouton.addEventListener("click", () => ouvrirFabrication(nom, meshes.get(nom)));
      li.append(bouton);
      liste.append(li);
    }
  } catch (erreur) {
    console.error(erreur);
    avis("Les données du modèle n'ont pas pu être chargées. Le site doit être servi par un serveur web (voir le README).");
  }
}

async function demarrer() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 10, 20000);
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1f2a, 1.6));
  const soleil = new THREE.DirectionalLight(0xffffff, 2.4);
  soleil.position.set(600, 1200, 500);
  scene.add(soleil);
  const contre = new THREE.DirectionalLight(0xff9a66, 1.2);
  contre.position.set(-800, 200, -900);
  scene.add(contre);

  // pivot : orientation de l'avion ; centre : ramène le centre de l'avion sur l'origine.
  const pivot = new THREE.Group();
  const centre = new THREE.Group();
  pivot.add(centre);
  scene.add(pivot);

  let cliquables = [];
  let films = [];
  let fiches = {};
  let rayon = 1;

  // Met en place l'avion de la version choisie ; l'autre reste en mémoire pour y revenir vite.
  async function installer() {
    const demandee = version();
    const { meshes, pieces, fiches: nouvelles } = await chargerModele(demandee);
    if (demandee !== version()) {
      return; // l'utilisateur a déjà rechangé d'avis
    }
    surligner(null);
    centre.clear();
    centre.position.set(0, 0, 0);
    cliquables = [];
    films = [];
    fiches = nouvelles;
    let rang = 0;
    const noms = [...meshes.keys()].sort((a, b) => (pieces[a]?.eclate?.[1] ?? 0) - (pieces[b]?.eclate?.[1] ?? 0));
    for (const nom of noms) {
      const mesh = meshes.get(nom);
      const info = pieces[nom] ?? { categorie: "imprime", eclate: [0, 0, 0] };
      mesh.position.set(0, 0, 0);
      mesh.material = materiau(nom, info.categorie);
      mesh.userData = {
        nom,
        direction: new THREE.Vector3(...info.eclate),
        // Les pièces partent l'une après l'autre : le décalage dépend de leur rang.
        retard: (rang++ / noms.length) * 0.35,
      };
      centre.add(mesh);
      if (info.categorie === "film") {
        films.push(mesh);
      } else {
        cliquables.push(mesh);
      }
    }
    // Mesuré hors du pivot, qui tourne.
    const boite = new THREE.Box3();
    for (const mesh of meshes.values()) {
      mesh.geometry.computeBoundingBox();
      boite.union(mesh.geometry.boundingBox);
    }
    centre.position.copy(boite.getCenter(new THREE.Vector3())).negate();
    rayon = boite.getSize(new THREE.Vector3()).length() / 2;
  }

  // Orientation de départ : vue de trois quarts avant, un peu du dessus.
  // Le nez de l'avion pointe vers -z, à l'opposé de la caméra : Math.PI le tourne vers elle.
  const qHeros = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, Math.PI - 0.6, 0));
  const qReference = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.6, Math.PI + 0.2, 0));
  const qEclate = qReference.clone();
  let derniereAction = -Infinity;

  function redimensionner() {
    const l = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(l, h, false);
    camera.aspect = l / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(redimensionner).observe(canvas);
  redimensionner();

  // --- Défilement → éclatement ---
  let progression = 0;
  function lireProgression() {
    const r = section.getBoundingClientRect();
    const course = r.height - window.innerHeight;
    progression = course > 0 ? Math.min(Math.max(-r.top / course, 0), 1) : 0;
  }
  window.addEventListener("scroll", lireProgression, { passive: true });
  lireProgression();

  // --- Rotation à la souris (trackball : glisser fait tourner autour de l'axe
  //     perpendiculaire au mouvement, ce qui donne tangage, lacet et roulis) ---
  const pointeur = new THREE.Vector2();
  let saisie = null;
  let survol = null;
  const lanceur = new THREE.Raycaster();

  function cibleActuelle() {
    return smoothstep(0.1, 0.45, progression) > 0.5 ? qEclate : qHeros;
  }

  canvas.addEventListener("pointerdown", (e) => {
    saisie = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add("saisi");
  });
  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    pointeur.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    etiquette.style.left = e.clientX - r.left + "px";
    etiquette.style.top = e.clientY - r.top + "px";
    if (!saisie) {
      return;
    }
    const dx = e.clientX - saisie.x;
    const dy = e.clientY - saisie.y;
    saisie.x = e.clientX;
    saisie.y = e.clientY;
    const angle = Math.hypot(dx, dy) * SENSIBILITE;
    if (angle > 0) {
      const axe = new THREE.Vector3(dy, dx, 0).normalize().applyQuaternion(camera.quaternion);
      cibleActuelle().premultiply(new THREE.Quaternion().setFromAxisAngle(axe, angle));
    }
    derniereAction = performance.now();
  });
  function relacher(e) {
    if (!saisie) {
      return;
    }
    const clic = Math.hypot(e.clientX - saisie.x0, e.clientY - saisie.y0) < SEUIL_CLIC;
    canvas.releasePointerCapture(saisie.id);
    saisie = null;
    canvas.classList.remove("saisi");
    derniereAction = performance.now();
    if (clic && survol && e.type === "pointerup") {
      ouvrirFabrication(survol.userData.nom, survol);
    }
  }
  canvas.addEventListener("pointerup", relacher);
  canvas.addEventListener("pointercancel", relacher);
  canvas.addEventListener("pointerleave", () => {
    pointeur.set(9, 9);
  });

  function surligner(mesh) {
    if (survol === mesh) {
      return;
    }
    if (survol) {
      survol.material.emissive.setHex(0x000000);
    }
    survol = mesh;
    canvas.classList.toggle("sur-piece", !!mesh);
    etiquette.classList.toggle("visible", !!mesh);
    if (mesh) {
      mesh.material.emissive.setHex(0xff7a3d).multiplyScalar(0.35);
      const procede = { laser: "Découpe laser", impression: "Impression 3D", manuel: "À la main" }[fiches[famille(mesh.userData.nom)]?.procede] ?? "Du commerce";
      etiquette.innerHTML = "";
      etiquette.append(libelle(mesh.userData.nom, fiches));
      etiquette.append(Object.assign(document.createElement("small"), { textContent: procede }));
    }
  }

  try {
    await installer();
  } catch (erreur) {
    console.error(erreur);
    renderer.dispose();
    listeDeSecours();
    return;
  }
  surVersion(() => installer().catch((erreur) => {
    console.error(erreur);
    avis("Cette version de l'avion n'a pas pu être chargée.");
  }));

  // --- Boucle ---
  let instant = performance.now();
  const qAffiche = new THREE.Quaternion();
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(section);

  function image(maintenant = performance.now()) {
    requestAnimationFrame(image);
    const dt = Math.min(Math.max((maintenant - instant) / 1000, 0), 0.05);
    instant = maintenant;
    if (!visible || document.querySelector(".fabrication[open]")) {
      return;
    }
    const p = progression;
    const eclatement = smoothstep(0.12, 0.62, p);
    const bascule = smoothstep(0.1, 0.45, p);

    if (!saisie && performance.now() - derniereAction > ATTENTE_AUTO && bascule < 1) {
      qHeros.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), VITESSE_AUTO * dt));
    }
    qAffiche.slerpQuaternions(qHeros, qEclate, bascule);
    pivot.quaternion.copy(qAffiche);

    for (const mesh of cliquables) {
      const { direction, retard } = mesh.userData;
      mesh.position.copy(direction).multiplyScalar(smoothstep(retard, retard + 0.65, eclatement));
    }
    for (const film of films) {
      film.material.opacity = 0.45 * (1 - smoothstep(0, 0.25, eclatement));
      film.visible = film.material.opacity > 0.01;
    }

    // La caméra recule pour garder les pièces éclatées dans le champ.
    // Entier, l'avion est remonté au-dessus du titre ; éclaté, il descend sous le texte.
    const distance = rayon * (2.5 + 1.5 * eclatement) / Math.min(camera.aspect, 1.3) * 1.3;
    camera.position.set(0, rayon * 0.1, distance);
    camera.lookAt(0, rayon * (0.28 * eclatement - 0.2 * (1 - eclatement)), 0);

    texteHeros.classList.toggle("cache", p > 0.06);
    texteEclate.classList.toggle("cache", eclatement < 0.97);
    indice.style.opacity = p > 0.02 ? 0 : 1;

    if (eclatement > 0.97 && !saisie) {
      lanceur.setFromCamera(pointeur, camera);
      const touche = lanceur.intersectObjects(cliquables, false)[0];
      surligner(touche ? touche.object : null);
    } else if (survol && !saisie) {
      surligner(null);
    }
    renderer.render(scene, camera);
  }
  image();
}

if (mouvementReduit || !webglDisponible()) {
  listeDeSecours();
  surVersion(listeDeSecours);
} else {
  demarrer();
}

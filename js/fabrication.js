// Fenêtre ouverte au clic sur une pièce : sa fiche, et l'animation de sa fabrication.
//  - nervures : découpe laser en 2D, la tête suit le vrai contour de la nervure ;
//  - pièces imprimées : la pièce monte du plateau couche par couche, la buse suit le
//    contour de la couche en cours (contours précalculés par outils/preparer_modele.py) ;
//  - pièces du commerce et film : la pièce tourne simplement sur un socle.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mouvementReduit, texte } from "./commun.js";
import { chargerModele, famille, libelle, materiau } from "./modele.js";

const DUREE_LASER = 7;        // s
const DUREE_IMPRESSION = 11;  // s
const PROCEDES = {
  laser: "Découpe laser",
  impression: "Impression 3D",
  achete: "Composant du commerce",
  manuel: "Pose à la main",
};

const dialogue = document.querySelector(".fabrication");
const vue = dialogue.querySelector(".fabrication-vue");
const etat = dialogue.querySelector(".fabrication-etat");
let arreter = () => {};
let rejouer = () => {};

dialogue.querySelector(".fermer").addEventListener("click", () => dialogue.close());
dialogue.addEventListener("close", () => arreter());
dialogue.addEventListener("click", (e) => {
  if (e.target === dialogue) {
    dialogue.close(); // clic sur le fond
  }
});
dialogue.querySelector(".rejouer").addEventListener("click", () => rejouer());

function nouveauCanvas() {
  const canvas = document.createElement("canvas");
  vue.querySelector("canvas").replaceWith(canvas);
  return canvas;
}

function remplirFiche(nom, fiche, fiches) {
  const champ = (classe, valeur) => dialogue.querySelector(classe).replaceChildren(texte(valeur));
  champ(".fabrication-procede", PROCEDES[fiche.procede] ?? "");
  champ("#fabrication-titre", libelle(nom, fiches));
  champ(".fabrication-nombre", fiche.nombre ? "Nombre : " + fiche.nombre : "");
  champ(".fabrication-materiau", fiche.materiau);
  champ(".fabrication-masse", fiche.masse);
  champ(".pourquoi", fiche.pourquoi);
  const reglages = dialogue.querySelector(".fabrication-reglages");
  reglages.replaceChildren(...(fiche.reglages ?? []).map((r) => {
    const li = document.createElement("li");
    li.append(texte(r));
    return li;
  }));
}

export async function ouvrirFabrication(nom, mesh) {
  const { trajectoires, fiches, pieces } = await chargerModele();
  const fiche = fiches[famille(nom)] ?? { titre: nom, procede: "achete" };
  arreter();
  remplirFiche(nom, fiche, fiches);
  dialogue.showModal();
  const trajet = trajectoires[nom];
  const lancer = () => {
    arreter();
    const canvas = nouveauCanvas();
    if (trajet?.procede === "laser") {
      arreter = animerLaser(canvas, trajet.contours);
    } else {
      try {
        arreter = animer3D(canvas, nom, mesh, pieces[nom]?.categorie, trajet?.procede === "impression" ? trajet : null, fiche.procede);
      } catch (erreur) {
        console.error(erreur);
        etat.textContent = "Vue 3D indisponible dans ce navigateur";
      }
    }
  };
  rejouer = lancer;
  lancer();
}

// ---------------------------------------------------------------- découpe laser

function animerLaser(canvas, contours) {
  const ctx = canvas.getContext("2d");
  // Les trous d'abord, le contour extérieur en dernier : sinon la pièce, libérée,
  // bougerait pendant qu'on découpe ses trous.
  const ordre = [...contours.slice(1), contours[0]];
  const tous = contours.flat();
  const min = [Math.min(...tous.map((p) => p[0])), Math.min(...tous.map((p) => p[1]))];
  const max = [Math.max(...tous.map((p) => p[0])), Math.max(...tous.map((p) => p[1]))];

  let echelle, origine, plaque;
  function mettreAEchelle() {
    const dpr = Math.min(window.devicePixelRatio, 2);
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    const l = canvas.width, h = canvas.height;
    plaque = { x: l * 0.06, y: h * 0.12, l: l * 0.88, h: h * 0.72 };
    echelle = Math.min(plaque.l * 0.82 / (max[0] - min[0]), plaque.h * 0.7 / (max[1] - min[1]));
    origine = [
      plaque.x + (plaque.l - (max[0] - min[0]) * echelle) / 2,
      plaque.y + (plaque.h + (max[1] - min[1]) * echelle) / 2,
    ];
  }
  const ecran = (p) => [origine[0] + (p[0] - min[0]) * echelle, origine[1] - (p[1] - min[1]) * echelle];

  // Chronologie : déplacements laser éteint entre les contours, puis découpe.
  const etapes = [];
  let precedent = [min[0], max[1] + (max[1] - min[1]) * 0.3];
  for (const contour of ordre) {
    etapes.push({ points: [precedent, contour[0]], allume: false });
    etapes.push({ points: contour, allume: true });
    precedent = contour[contour.length - 1];
  }
  for (const e of etapes) {
    e.cumul = [0];
    for (let i = 1; i < e.points.length; i++) {
      e.cumul.push(e.cumul[i - 1] + Math.hypot(e.points[i][0] - e.points[i - 1][0], e.points[i][1] - e.points[i - 1][1]));
    }
    e.longueur = e.cumul[e.cumul.length - 1];
  }
  const decoupe = etapes.filter((e) => e.allume).reduce((s, e) => s + e.longueur, 0);
  const vitesseCoupe = decoupe / DUREE_LASER;
  for (const e of etapes) {
    e.duree = e.allume ? e.longueur / vitesseCoupe : 0.35;
  }
  const total = etapes.reduce((s, e) => s + e.duree, 0);

  function pointA(e, d) {
    let i = 1;
    while (i < e.cumul.length - 1 && e.cumul[i] < d) i++;
    const a = e.points[i - 1], b = e.points[i];
    const t = (d - e.cumul[i - 1]) / Math.max(e.cumul[i] - e.cumul[i - 1], 1e-9);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  function tracer(points) {
    ctx.beginPath();
    points.forEach((p, i) => {
      const [x, y] = ecran(p);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
  }

  const etincelles = [];
  let debut = performance.now();
  let precedentT = debut;
  let anim = 0;

  function dessiner(maintenant) {
    const dt = (maintenant - precedentT) / 1000;
    precedentT = maintenant;
    let t = mouvementReduit ? total + 2 : (maintenant - debut) / 1000;
    const l = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, l, h);

    // Plaque de bois et son veinage.
    const bois = ctx.createLinearGradient(0, plaque.y, 0, plaque.y + plaque.h);
    bois.addColorStop(0, "#d9b47c");
    bois.addColorStop(1, "#c79c62");
    ctx.fillStyle = bois;
    ctx.fillRect(plaque.x, plaque.y, plaque.l, plaque.h);
    ctx.strokeStyle = "rgba(120, 80, 40, .12)";
    ctx.lineWidth = 1;
    for (let k = 0; k < 18; k++) {
      ctx.beginPath();
      const y0 = plaque.y + (k + 0.5) * plaque.h / 18;
      ctx.moveTo(plaque.x, y0);
      ctx.bezierCurveTo(plaque.x + plaque.l * 0.3, y0 + 6 * Math.sin(k), plaque.x + plaque.l * 0.7, y0 - 6 * Math.cos(k), plaque.x + plaque.l, y0);
      ctx.stroke();
    }

    // Parcours : ce qui est déjà brûlé, et la position de la tête.
    let tete = ecran(etapes[0].points[0]);
    let allume = false;
    let reste = t;
    let fini = true;
    ctx.lineJoin = "round";
    for (const e of etapes) {
      if (reste <= 0) {
        fini = false;
        break;
      }
      const part = Math.min(reste / e.duree, 1);
      reste -= e.duree;
      const d = part * e.longueur;
      const p = pointA(e, d);
      if (e.allume) {
        const faits = e.points.filter((_, i) => e.cumul[i] <= d);
        faits.push(p);
        tracer(faits);
        ctx.strokeStyle = "rgba(70, 35, 10, .25)";
        ctx.lineWidth = 5 * (canvas.width / canvas.clientWidth);
        ctx.stroke();
        ctx.strokeStyle = "#2c1a0c";
        ctx.lineWidth = 1.6 * (canvas.width / canvas.clientWidth);
        ctx.stroke();
      }
      tete = ecran(p);
      allume = e.allume && part < 1;
      if (part < 1) {
        fini = false;
      }
    }

    // Fin : la tête retourne à l'origine et la pièce se détache de la plaque.
    const apresFin = fini ? Math.min((t - total) / 1.2, 1) : 0;
    if (fini) {
      const repos = [plaque.x + 0.04 * plaque.l, plaque.y + 0.06 * plaque.h];
      tete = [tete[0] + (repos[0] - tete[0]) * apresFin, tete[1] + (repos[1] - tete[1]) * apresFin];
    }
    if (fini) {
      ctx.save();
      ctx.translate(0, -10 * apresFin * (canvas.width / canvas.clientWidth));
      ctx.shadowColor = "rgba(0, 0, 0, .45)";
      ctx.shadowBlur = 18 * apresFin;
      ctx.shadowOffsetY = 10 * apresFin;
      ctx.beginPath();
      for (const c of contours) {
        c.forEach((p, i) => {
          const [x, y] = ecran(p);
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.closePath();
      }
      ctx.fillStyle = "#e6c690";
      ctx.fill("evenodd");
      ctx.restore();
    }

    // Portique : un rail transversal qui suit la tête, et le chariot.
    const k = canvas.width / canvas.clientWidth;
    ctx.fillStyle = "rgba(20, 26, 38, .85)";
    ctx.fillRect(plaque.x - 10 * k, tete[1] - 5 * k, plaque.l + 20 * k, 10 * k);
    ctx.fillStyle = "#3a4458";
    ctx.fillRect(tete[0] - 14 * k, tete[1] - 14 * k, 28 * k, 28 * k);
    ctx.strokeStyle = "rgba(255, 255, 255, .25)";
    ctx.strokeRect(tete[0] - 14 * k, tete[1] - 14 * k, 28 * k, 28 * k);

    if (allume) {
      const r = (10 + 3 * Math.random()) * k;
      const halo = ctx.createRadialGradient(tete[0], tete[1], 0, tete[0], tete[1], r * 2.2);
      halo.addColorStop(0, "#ffffff");
      halo.addColorStop(0.15, "#ffd0c0");
      halo.addColorStop(0.35, "rgba(255, 45, 45, .9)");
      halo.addColorStop(1, "rgba(255, 45, 45, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(tete[0], tete[1], r * 2.2, 0, Math.PI * 2);
      ctx.fill();
      for (let n = 0; n < 3; n++) {
        const a = Math.random() * Math.PI * 2;
        const v = (60 + Math.random() * 140) * k;
        etincelles.push({ x: tete[0], y: tete[1], vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40 * k, vie: 0.35 + Math.random() * 0.25 });
      }
    } else {
      ctx.fillStyle = "rgba(255, 45, 45, .5)";
      ctx.beginPath();
      ctx.arc(tete[0], tete[1], 2.5 * k, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = etincelles.length - 1; i >= 0; i--) {
      const s = etincelles[i];
      s.vie -= dt;
      if (s.vie <= 0) {
        etincelles.splice(i, 1);
        continue;
      }
      s.vy += 400 * k * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      ctx.fillStyle = `rgba(255, ${150 + 80 * Math.random() | 0}, 60, ${Math.min(s.vie * 3, 1)})`;
      ctx.fillRect(s.x, s.y, 2 * k, 2 * k);
    }

    const avance = Math.min(Math.max(t, 0) / total, 1);
    etat.textContent = fini ? "Pièce découpée" : "Découpe laser · " + Math.round(avance * 100) + " %";
    if (!(fini && apresFin >= 1 && etincelles.length === 0)) {
      anim = requestAnimationFrame(dessiner);
    }
  }

  const observateur = new ResizeObserver(() => {
    mettreAEchelle();
    if (mouvementReduit) dessiner(performance.now());
  });
  observateur.observe(canvas);
  mettreAEchelle();
  anim = requestAnimationFrame(dessiner);
  return () => {
    cancelAnimationFrame(anim);
    observateur.disconnect();
  };
}

// ------------------------------------------------- impression 3D et présentation

// Rotation qui amène l'axe d'impression (repère de la CAO) à la verticale de three.js.
// La CAO (x arrière, y droite, z haut) est passée en three.js par (x, y, z) → (y, z, x).
function rotationImpression({ axe, haut } = {}) {
  const m = new THREE.Matrix4();
  if (haut) { // V2 : direction du haut à l'impression, déjà en repère three.js
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...haut), new THREE.Vector3(0, 1, 0));
    return m.makeRotationFromQuaternion(q);
  }
  if (axe === "y") {
    return m.makeRotationZ(Math.PI / 2);   // three x → haut
  }
  if (axe === "x") {
    return m.makeRotationX(-Math.PI / 2);  // three z → haut
  }
  return m;                                // three y est déjà le haut
}

function animer3D(canvas, nom, mesh, categorie, trajet, procede) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.localClippingEnabled = true;
  renderer.setClearColor(0x18212f);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xe6ecff, 0x20242c, 1.5));
  const soleil = new THREE.DirectionalLight(0xffffff, 2.2);
  soleil.position.set(1, 2, 1.5);
  scene.add(soleil);

  // Pièce posée : axe d'impression vers le haut, centrée, le bas sur le plateau.
  const geometrie = mesh.geometry;
  geometrie.computeBoundingBox();
  const rotation = rotationImpression(trajet ?? undefined);
  // Boîte exacte des sommets tournés : celle de la boîte tournée laisserait la pièce en l'air.
  const boite = new THREE.Box3().setFromBufferAttribute(geometrie.getAttribute("position").clone().applyMatrix4(rotation));
  const centre = boite.getCenter(new THREE.Vector3());
  const pose = new THREE.Matrix4().makeTranslation(-centre.x, -boite.min.y, -centre.z).multiply(rotation);
  const taille = boite.getSize(new THREE.Vector3());

  const plan = new THREE.Plane(new THREE.Vector3(0, -1, 0), trajet ? 0 : 1e6);
  const matiere = materiau(nom, categorie);
  matiere.clippingPlanes = [plan];
  if (procede === "manuel") {
    matiere.opacity = 0.8;
  }
  const piece = new THREE.Mesh(geometrie, matiere);
  piece.matrixAutoUpdate = false;
  piece.matrix.copy(pose);
  scene.add(piece);

  // Plateau (impression) ou simple socle.
  const largeur = Math.max(taille.x, taille.z) * 1.5 + 20;
  const plateau = new THREE.Mesh(
    trajet ? new THREE.BoxGeometry(largeur, 4, largeur) : new THREE.CylinderGeometry(largeur / 2, largeur / 2, 4, 64),
    new THREE.MeshStandardMaterial({ color: trajet ? 0x2b313c : 0x252c39, roughness: 0.7 }),
  );
  plateau.position.y = -2;
  scene.add(plateau);
  if (trajet) {
    const grille = new THREE.GridHelper(largeur, 16, 0x4a5466, 0x3a4352);
    grille.position.y = 0.1;
    scene.add(grille);
  }

  // Tête d'impression et portique.
  const tete = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa3b2, metalness: 0.6, roughness: 0.35 });
  const bloc = new THREE.Mesh(new THREE.BoxGeometry(22, 18, 22), new THREE.MeshStandardMaterial({ color: 0x30363f, roughness: 0.5 }));
  bloc.position.y = 21;
  const buse = new THREE.Mesh(new THREE.ConeGeometry(4, 10, 24), metal);
  buse.rotation.x = Math.PI;
  buse.position.y = 6;
  const lueur = new THREE.PointLight(0xff8a50, 0, 60);
  lueur.position.y = 1;
  tete.add(bloc, buse, lueur);
  const portique = new THREE.Mesh(new THREE.BoxGeometry(largeur + 30, 8, 8), metal);
  if (trajet) {
    scene.add(tete, portique);
  }

  // Contours des couches, posés comme la pièce.
  const couches = (trajet?.couches ?? []).map((c) => {
    const points = c.boucles.flat().map((p) => new THREE.Vector3(...p).applyMatrix4(pose));
    const cumul = [0];
    for (let i = 1; i < points.length; i++) cumul.push(cumul[i - 1] + points[i].distanceTo(points[i - 1]));
    return { h: c.h, points, cumul };
  });

  const camera = new THREE.PerspectiveCamera(35, 1, 1, 10000);
  const recul = Math.max(taille.y * 1.9, largeur * 1.6);
  camera.position.set(0.55, 0.5, 0.67).normalize().multiplyScalar(recul).add(new THREE.Vector3(0, taille.y * 0.45, 0));
  const controles = new OrbitControls(camera, canvas);
  controles.target.set(0, taille.y * 0.45, 0);
  controles.enableDamping = true;
  controles.autoRotate = !mouvementReduit;
  controles.autoRotateSpeed = trajet ? 0.8 : 2;
  controles.update();

  const observateur = new ResizeObserver(() => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
  });
  observateur.observe(canvas);

  const debut = performance.now();
  const position = new THREE.Vector3();
  let anim = 0;

  function image(maintenant) {
    anim = requestAnimationFrame(image);
    if (trajet) {
      // L'horodatage de requestAnimationFrame peut précéder debut : on borne aussi à 0.
      const u = mouvementReduit ? 1 : Math.min(Math.max((maintenant - debut) / 1000 / DUREE_IMPRESSION, 0), 1);
      const n = couches.length;
      const L = u * n;
      const i = Math.min(Math.floor(L), n - 1);
      const f = L - i;
      const bas = i ? couches[i - 1].h : 0;
      const hauteur = u >= 1 ? taille.y + 1 : bas + (couches[i].h - bas) * f;
      plan.constant = hauteur;

      const c = couches[i];
      if (u < 1 && c.points.length > 1) {
        const d = f * c.cumul[c.cumul.length - 1];
        let k = 1;
        while (k < c.cumul.length - 1 && c.cumul[k] < d) k++;
        const t = (d - c.cumul[k - 1]) / Math.max(c.cumul[k] - c.cumul[k - 1], 1e-9);
        position.lerpVectors(c.points[k - 1], c.points[k], t);
        tete.position.set(position.x, hauteur, position.z);
        lueur.intensity = 4000;
        etat.textContent = `Impression · couche ${i + 1} / ${n}`;
      } else {
        // Fin : la tête remonte et s'écarte.
        tete.position.lerp(new THREE.Vector3(largeur / 2, taille.y + 40, -largeur / 2), 0.04);
        lueur.intensity = 0;
        etat.textContent = "Pièce imprimée";
      }
      portique.position.set(0, tete.position.y + 34, tete.position.z);
    } else {
      etat.textContent = PROCEDES[procede] ?? "";
    }
    controles.update();
    renderer.render(scene, camera);
  }
  anim = requestAnimationFrame(image);

  return () => {
    cancelAnimationFrame(anim);
    observateur.disconnect();
    controles.dispose();
    matiere.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };
}

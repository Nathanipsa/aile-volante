// Effets communs à toutes les pages : barre de lecture, en-tête, menu mobile,
// apparition au défilement, compteurs, bouton du rapport, vidéos YouTube.
// Sans ce script la page reste lisible : rien n'est caché dans le HTML ni le CSS.

export const mouvementReduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const DUREE_COMPTEUR = 1600; // ms

const A_FAIRE_APPARAITRE = ".bloc h2, .bloc p, .bloc .carte, .bloc .chiffres li, .bloc .etapes li, .bloc table, .bloc .video, .vol";

export async function chargerJSON(chemin) {
  const reponse = await fetch(chemin);
  if (!reponse.ok) {
    throw new Error(chemin + " : " + reponse.status);
  }
  return reponse.json();
}

export function avis(message) {
  const element = document.createElement("div");
  element.className = "avis";
  element.setAttribute("role", "status");
  element.textContent = message;
  document.body.append(element);
  setTimeout(() => element.remove(), 6000);
}

// Texte sûr, avec les mentions « [À COMPLÉTER] » mises en évidence.
export function texte(chaine) {
  const fragment = document.createDocumentFragment();
  String(chaine ?? "").split(/(\[À (?:COMPLÉTER|CONFIRMER)[^\]]*\])/).forEach((morceau, i) => {
    if (i % 2) {
      const marque = document.createElement("span");
      marque.className = "a-completer";
      marque.textContent = morceau;
      fragment.append(marque);
    } else if (morceau) {
      fragment.append(morceau);
    }
  });
  return fragment;
}

function barreEtEnTete() {
  const barre = document.querySelector(".progression");
  const entete = document.querySelector(".entete");
  const menu = document.querySelector(".menu");
  let dernierY = window.scrollY;
  let enAttente = false;

  function maj() {
    const y = window.scrollY;
    const hauteur = document.documentElement.scrollHeight - window.innerHeight;
    barre.style.transform = "scaleX(" + (hauteur > 0 ? Math.min(y / hauteur, 1) : 0) + ")";
    entete.classList.toggle("defile", y > 10);
    const menuOuvert = menu.classList.contains("ouvert") || menu.matches(":focus-within");
    if (!menuOuvert && y > dernierY + 6 && y > 300) {
      entete.classList.add("masque");
    } else if (y < dernierY - 6 || y <= 300) {
      entete.classList.remove("masque");
    }
    dernierY = y;
    enAttente = false;
  }
  window.addEventListener("scroll", () => {
    if (!enAttente) {
      enAttente = true;
      requestAnimationFrame(maj);
    }
  }, { passive: true });
  window.addEventListener("resize", maj);
  maj();
}

function menuMobile() {
  const bouton = document.querySelector(".bouton-menu");
  const menu = document.querySelector(".menu");
  bouton.addEventListener("click", () => {
    bouton.setAttribute("aria-expanded", menu.classList.toggle("ouvert"));
  });
}

function animerCompteur(element) {
  const cible = parseFloat(element.dataset.compteur);
  const decimales = (element.dataset.compteur.split(".")[1] || "").length;
  const debut = performance.now();
  function etape(maintenant) {
    const t = Math.min((maintenant - debut) / DUREE_COMPTEUR, 1);
    const ralenti = 1 - Math.pow(1 - t, 3);
    element.firstChild.textContent = (cible * ralenti).toFixed(decimales).replace(".", ",");
    if (t < 1) {
      requestAnimationFrame(etape);
    }
  }
  requestAnimationFrame(etape);
}

export function revelerAuDefilement(racine = document) {
  if (mouvementReduit) {
    return;
  }
  const observateur = new IntersectionObserver((entrees) => {
    for (const entree of entrees) {
      if (entree.isIntersecting) {
        entree.target.classList.remove("cache");
        entree.target.querySelectorAll("[data-compteur]").forEach(animerCompteur);
        observateur.unobserve(entree.target);
      }
    }
  }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });

  const rangs = new Map(); // voisins d'un même parent : ils montent l'un après l'autre
  racine.querySelectorAll(A_FAIRE_APPARAITRE).forEach((element) => {
    if (element.classList.contains("apparition") || element.parentElement.closest(".apparition")) {
      return;
    }
    element.classList.add("apparition");
    if (element.getBoundingClientRect().top > window.innerHeight) {
      const rang = rangs.get(element.parentElement) || 0;
      rangs.set(element.parentElement, rang + 1);
      element.style.setProperty("--delai", Math.min(rang, 5) * 0.12 + "s");
      element.classList.add("cache");
    }
    observateur.observe(element);
  });
}

// Rapport : un clic l'ouvre dans un nouvel onglet et le télécharge. Sans JS, le lien
// (target="_blank") l'ouvre seulement.
function boutonRapport() {
  document.querySelectorAll("[data-rapport]").forEach((lien) => {
    lien.addEventListener("click", async (evenement) => {
      evenement.preventDefault();
      const adresse = lien.getAttribute("href");
      try {
        const reponse = await fetch(adresse, { method: "HEAD" });
        if (!reponse.ok) {
          throw new Error();
        }
      } catch {
        avis("Le rapport n'est pas encore en ligne.");
        return;
      }
      window.open(adresse, "_blank", "noopener");
      const telechargement = document.createElement("a");
      telechargement.href = adresse;
      telechargement.download = "Rapport_aile_volante.pdf";
      document.body.append(telechargement);
      telechargement.click();
      telechargement.remove();
    });
  });
}

// Lecteur YouTube chargé seulement au clic, en domaine sans cookie : rien n'est
// envoyé à YouTube tant que le visiteur n'a pas lancé la vidéo.
export function video(conteneur, identifiant, titre) {
  conteneur.classList.add("video");
  conteneur.replaceChildren();
  const bloc = document.createElement("div");
  if (!identifiant) {
    bloc.innerHTML = '<span class="capitales">Vidéo à venir</span>';
    bloc.append(Object.assign(document.createElement("p"), { textContent: titre }));
    conteneur.append(bloc);
    return;
  }
  const bouton = document.createElement("button");
  bouton.className = "bouton";
  bouton.textContent = "▶ Lancer la vidéo";
  bouton.addEventListener("click", () => {
    const cadre = document.createElement("iframe");
    cadre.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(identifiant) + "?autoplay=1&rel=0";
    cadre.title = titre;
    cadre.allow = "autoplay; fullscreen; picture-in-picture";
    cadre.allowFullscreen = true;
    conteneur.replaceChildren(cadre);
  });
  bloc.append(bouton, Object.assign(document.createElement("p"), { textContent: titre + " (YouTube)" }));
  conteneur.append(bloc);
}

barreEtEnTete();
menuMobile();
boutonRapport();
revelerAuDefilement();
if (mouvementReduit) {
  document.querySelectorAll("[data-compteur]").forEach((e) => {
    e.firstChild.textContent = e.dataset.compteur.replace(".", ",");
  });
}

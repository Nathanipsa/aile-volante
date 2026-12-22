"""Prépare le modèle 3D de la V1 à partir des STL de CATIA (V2 : preparer_v2.py).

Écrit dans assets/modele/v1/ :
  - avion.glb          : un nœud nommé par pièce, repère three.js (Y en haut), en mm ;
  - trajectoires.json  : contour de chaque nervure (laser) et contours par couche des
                         pièces imprimées (buse), en mm.

    python outils/preparer_modele.py [--stl Avion.stl] [--central nathan_central.stl]

Par défaut les STL sont cherchés dans le dossier du projet, parent du dépôt du site.
Les pièces sont repérées par leur rang dans Avion.stl (CATIA écrit les corps l'un après
l'autre) : si le STL est réexporté, relancer avec --lister et mettre à jour BLOCS.
"""
import argparse
import json
import os
import struct
from pathlib import Path

import sys

import numpy as np

SITE = Path(__file__).resolve().parent.parent
PROJET = SITE.parent
SORTIE = SITE / "assets" / "modele" / "v1"

# Le film thermorétractable n'est pas dans la CAO : il est construit d'après geometrie.py
# entre le BA (0,20 c) et le BF (0,80 c), décollé de EPAISSEUR_FILM pour ne pas se
# confondre avec le bord des nervures.
FILM_X = (0.20, 0.80)
FILM_Y = (46.0, 482.0)
EPAISSEUR_FILM = 0.4

# Rang du bloc dans Avion.stl → (id de la pièce, catégorie). Plusieurs blocs peuvent
# former une même pièce. Le bloc 1 (ancien corps central) est remplacé par --central.
BLOCS = {
    0: ("coque", "imprime"),
    2: ("nervure_d1", "nervure"), 3: ("nervure_d2", "nervure"), 4: ("nervure_d3", "nervure"),
    5: ("nervure_d7", "nervure"), 6: ("nervure_d6", "nervure"), 7: ("nervure_d5", "nervure"),
    8: ("nervure_d4", "nervure"),
    9: ("ba_d", "imprime"),
    10: ("piece_d", "inconnue"),
    11: ("bf_saumon_d", "imprime"),
    12: ("nervure_g1", "nervure"), 13: ("nervure_g2", "nervure"), 14: ("nervure_g3", "nervure"),
    15: ("nervure_g7", "nervure"), 16: ("nervure_g6", "nervure"), 17: ("nervure_g5", "nervure"),
    18: ("nervure_g4", "nervure"),
    19: ("ba_g", "imprime"),
    20: ("piece_g", "inconnue"),
    21: ("bf_saumon_g", "imprime"),
    22: ("gouverne", "imprime"),
    23: ("cle", "imprime"),
    24: ("longeron_d", "achete"), 25: ("longeron_g", "achete"),
    26: ("carte", "electronique"),
    27: ("servo", "electronique"),
    28: ("batterie", "electronique"),
    29: ("gouverne", "imprime"),            # axes de la gouverne, rangés avec elle
}

# Décalage de chaque pièce dans la vue éclatée, en mm, repère CAO (x vers l'arrière,
# y vers la droite, z en haut). La droite est y > 0.
ECLATE = {
    "corps_central": (0, 0, -90), "coque": (0, 0, 150), "carte": (-60, 0, 110),
    "batterie": (0, 0, 70), "servo": (20, 0, 190), "gouverne": (140, 0, -40),
    "cle": (0, 0, 230),
}
# Le film ne se déplace pas dans la vue éclatée : il s'efface (scene.js).


def lire_stl(chemin):
    """Triangles (n, 3, 3) d'un STL binaire ou ASCII (CATIA écrit les deux)."""
    b = Path(chemin).read_bytes()
    n = struct.unpack("<I", b[80:84])[0]
    if len(b) != 84 + 50 * n:
        sommets = [l.split()[1:] for l in b.decode().splitlines() if l.lstrip().startswith("vertex")]
        return np.array(sommets, float).reshape(-1, 3, 3)
    dt = np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
    return np.frombuffer(b, dt, n, 84)["v"].astype(float)


def composantes(tri):
    """Numéro de coque (sommets soudés au µm) de chaque triangle."""
    _, inv = np.unique(np.round(tri.reshape(-1, 3), 3), axis=0, return_inverse=True)
    inv = inv.reshape(-1, 3)
    parent = np.arange(inv.max() + 1)

    def racine(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for a, b, c in inv:
        ra = racine(a)
        parent[racine(b)] = ra
        parent[racine(c)] = ra
    return np.array([racine(a) for a in inv[:, 0]])


def blocs(tri):
    """Découpe Avion.stl en blocs contigus de même coque, dans l'ordre du fichier."""
    c = composantes(tri)
    bornes = np.r_[0, np.flatnonzero(np.diff(c)) + 1, len(tri)]
    return [tri[i:j] for i, j in zip(bornes[:-1], bornes[1:])]


def couper(tri, axe, valeur):
    """Sépare les triangles par le plan coord[axe] = valeur, en coupant ceux qui le
    traversent : renvoie (dessous, dessus), maillages ouverts sur la coupe."""
    d = tri[:, :, axe] - valeur
    dessous, dessus = [tri[(d <= 0).all(1)]], [tri[(d >= 0).all(1)]]
    for t, dd in zip(tri[(d.min(1) < 0) & (d.max(1) > 0)], d[(d.min(1) < 0) & (d.max(1) > 0)]):
        # On fait tourner le triangle pour que le sommet seul de son côté soit le premier.
        seul = [i for i in range(3) if (dd[i] < 0) != (dd[(i + 1) % 3] < 0) and (dd[i] < 0) != (dd[(i + 2) % 3] < 0)][0]
        a, b, c = t[seul], t[(seul + 1) % 3], t[(seul + 2) % 3]
        da, db, dc = dd[seul], dd[(seul + 1) % 3], dd[(seul + 2) % 3]
        p = a + da / (da - db) * (b - a)
        q = a + da / (da - dc) * (c - a)
        cote_a, cote_bc = [[a, p, q]], [[p, b, c], [p, c, q]]
        if da < 0:
            dessous.append(np.array(cote_a)); dessus.append(np.array(cote_bc))
        else:
            dessus.append(np.array(cote_a)); dessous.append(np.array(cote_bc))
    return np.concatenate(dessous), np.concatenate(dessus)


def segments_coupe(tri, axe, valeur):
    """Segments 3D de l'intersection du maillage avec le plan coord[axe] = valeur."""
    d = tri[:, :, axe] - valeur
    m = (d.min(1) < 0) & (d.max(1) > 0)
    segs = []
    for t, dd in zip(tri[m], d[m]):
        pts = [t[i] + dd[i] / (dd[i] - dd[j]) * (t[j] - t[i])
               for i, j in ((0, 1), (1, 2), (2, 0)) if (dd[i] < 0) != (dd[j] < 0)]
        if len(pts) == 2:
            segs.append(pts)
    return np.array(segs).reshape(-1, 2, 3)


def chainer(segs, tol=0.05):
    """Relie les segments bout à bout en boucles (listes de points), la plus longue d'abord."""
    cle = lambda p: tuple(np.round(p / tol).astype(int))
    voisins = {}
    for i, (a, b) in enumerate(segs):
        voisins.setdefault(cle(a), []).append((i, 1))
        voisins.setdefault(cle(b), []).append((i, 0))
    vu = np.zeros(len(segs), bool)
    boucles = []
    for depart in range(len(segs)):
        if vu[depart]:
            continue
        vu[depart] = True
        boucle = [segs[depart][0], segs[depart][1]]
        while True:
            suite = [(i, k) for i, k in voisins.get(cle(boucle[-1]), []) if not vu[i]]
            if not suite:
                break
            i, k = suite[0]
            vu[i] = True
            boucle.append(segs[i][k])
        boucles.append(np.array(boucle))
    longueur = lambda b: np.linalg.norm(np.diff(b, axis=0), axis=1).sum()
    return sorted(boucles, key=longueur, reverse=True)


def reechantillonner(boucle, pas):
    """Points espacés d'environ pas mm le long de la boucle."""
    l = np.r_[0, np.cumsum(np.linalg.norm(np.diff(boucle, axis=0), axis=1))]
    if l[-1] < pas:
        return boucle
    s = np.linspace(0, l[-1], int(l[-1] / pas) + 1)
    return np.column_stack([np.interp(s, l, boucle[:, k]) for k in range(boucle.shape[1])])


def vers_three(p):
    """Repère CAO (x arrière, y droite, z haut) → three.js (x droite, y haut, z arrière).
    Permutation circulaire : le sens des triangles est conservé."""
    return p[..., [1, 2, 0]]


def ecrire_glb(pieces, chemin):
    """GLB minimal : un maillage indexé (positions seules) par pièce, un nœud nommé chacun."""
    binaire, vues, accesseurs, maillages, noeuds = bytearray(), [], [], [], []
    for nom, tri in pieces.items():
        p = vers_three(tri).reshape(-1, 3).astype(np.float32)
        sommets, indices = np.unique(np.round(p, 3), axis=0, return_inverse=True)
        sommets = sommets.astype(np.float32)
        indices = indices.astype(np.uint32).ravel()
        for donnees, cible in ((sommets, 34962), (indices, 34963)):
            vues.append({"buffer": 0, "byteOffset": len(binaire), "byteLength": donnees.nbytes, "target": cible})
            binaire += donnees.tobytes()
        accesseurs.append({"bufferView": len(vues) - 2, "componentType": 5126, "count": len(sommets),
                           "type": "VEC3", "min": sommets.min(0).tolist(), "max": sommets.max(0).tolist()})
        accesseurs.append({"bufferView": len(vues) - 1, "componentType": 5125, "count": len(indices), "type": "SCALAR"})
        maillages.append({"name": nom, "primitives": [{"attributes": {"POSITION": len(accesseurs) - 2},
                                                       "indices": len(accesseurs) - 1}]})
        noeuds.append({"name": nom, "mesh": len(maillages) - 1})
    gltf = {"asset": {"version": "2.0", "generator": "preparer_modele.py"},
            "scene": 0, "scenes": [{"nodes": list(range(len(noeuds)))}], "nodes": noeuds,
            "meshes": maillages, "accessors": accesseurs, "bufferViews": vues,
            "buffers": [{"byteLength": len(binaire)}]}
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    binaire += b"\0" * (-len(binaire) % 4)
    total = 12 + 8 + len(js) + 8 + len(binaire)
    chemin.write_bytes(struct.pack("<4sII", b"glTF", 2, total)
                       + struct.pack("<I4s", len(js), b"JSON") + js
                       + struct.pack("<I4s", len(binaire), b"BIN\0") + bytes(binaire))


def film(cote):
    """Triangles du film (extrados et intrados) d'une demi-aile, repère CAO."""
    os.environ["AILE"] = "v1"
    sys.path.insert(0, str(PROJET))
    from geometrie import corde, x_ba, z_d
    profil = np.loadtxt(PROJET / "LA2573A.dat", skiprows=1)
    nez = profil[:, 0].argmin()
    extrados, intrados = profil[:nez + 1][::-1], profil[nez:]
    xc = np.linspace(*FILM_X, 40)
    ys = np.linspace(*FILM_Y, 30)
    triangles = []
    for surface, signe in ((extrados, 1), (intrados, -1)):
        zc = np.interp(xc, surface[:, 0], surface[:, 1])
        grille = np.array([[[x_ba(y) + x * corde(y), cote * y, z_d(y) + z * corde(y) + signe * EPAISSEUR_FILM]
                             for x, z in zip(xc, zc)] for y in ys])
        for i in range(len(ys) - 1):
            for j in range(len(xc) - 1):
                a, b, c, d = grille[i, j], grille[i, j + 1], grille[i + 1, j + 1], grille[i + 1, j]
                triangles += [[a, b, c], [a, c, d]]
    return np.array(triangles)


def debut_saumon(tri):
    """y (en valeur absolue) où le saumon commence dans le bloc BF + saumon : la coupe
    passe brusquement d'un BF étroit (x > 150) à une section qui couvre presque la corde."""
    for y in np.arange(470, 495, 0.25):
        s = segments_coupe(tri, 1, y if tri[:, :, 1].mean() > 0 else -y)
        if len(s) and s[:, :, 0].min() < 150:
            return y - 0.25
    raise ValueError("début du saumon introuvable")


def eclatement(nom, tri):
    """Décalage de la pièce dans la vue éclatée (mm, repère CAO)."""
    if nom in ECLATE:
        return ECLATE[nom]
    if nom.startswith("film"):
        return (0, 0, 0)
    cote = 1 if tri[:, :, 1].mean() > 0 else -1
    if nom.startswith("nervure"):
        rang = int(nom[-1])
        return (0, cote * (40 + 25 * rang), 60 + 12 * rang)
    return {"ba": (-150, cote * 60, 0), "bf": (150, cote * 60, 0), "saumon": (40, cote * 280, 30),
            "longeron": (0, cote * 30, 140), "piece": (0, cote * 60, 180)}[nom.split("_")[0]]


def trajectoire_laser(tri):
    """Contour(s) de la nervure dans son plan, en 2D (x le long de la corde, z en haut)."""
    y = tri[:, :, 1].mean()
    boucles = chainer(segments_coupe(tri, 1, y))
    return [reechantillonner(b[:, [0, 2]], 1.0).round(2).tolist() for b in boucles if len(b) > 3]


# Axe vertical à l'impression (repère CAO) : le BA est imprimé debout, envergure verticale ;
# les autres à plat. Les deux tronçons du BA sont imprimés séparément, on anime le BA entier.
AXE_IMPRESSION = {"ba": 1}


def trajectoire_impression(nom, tri, couches=60):
    """Contours de la pièce, couche par couche le long de son axe d'impression."""
    axe = AXE_IMPRESSION.get(nom.split("_")[0], 2)
    bas, haut = tri[:, :, axe].min(), tri[:, :, axe].max()
    sortie = []
    for h in np.linspace(bas, haut, couches + 2)[1:-1]:
        boucles = chainer(segments_coupe(tri, axe, h))
        pas = max((haut - bas) / 40, 1.5)
        couche = [reechantillonner(b, pas) for b in boucles[:6] if len(b) > 3]
        sortie.append({"h": round(float(h - bas), 2),
                       "boucles": [vers_three(c).round(1).tolist() for c in couche]})
    return {"axe": "xyz"[axe], "hauteur": round(float(haut - bas), 2), "couches": sortie}


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--stl", default=PROJET / "CATIA" / "photos" / "Avion.stl", type=Path)
    ap.add_argument("--central", default=PROJET / "nathan_central.stl", type=Path)
    ap.add_argument("--lister", action="store_true", help="liste les blocs du STL et s'arrête")
    args = ap.parse_args()

    morceaux = blocs(lire_stl(args.stl))
    if args.lister or len(morceaux) != 30:
        for i, t in enumerate(morceaux):
            lo, hi = t.reshape(-1, 3).min(0), t.reshape(-1, 3).max(0)
            print(f"{i:3d} {BLOCS.get(i, ('?', ''))[0]:14s} {len(t):7d} tri  x {lo[0]:7.1f}..{hi[0]:7.1f}"
                  f"  y {lo[1]:7.1f}..{hi[1]:7.1f}  z {lo[2]:6.1f}..{hi[2]:6.1f}")
        if len(morceaux) != 30:
            raise SystemExit(f"{len(morceaux)} blocs au lieu de 30 : STL réexporté, mettre BLOCS à jour")
        return

    pieces = {"corps_central": lire_stl(args.central)}
    categories = {"corps_central": "imprime"}
    for i, (nom, cat) in BLOCS.items():
        pieces[nom] = np.concatenate([pieces[nom], morceaux[i]]) if nom in pieces else morceaux[i]
        categories[nom] = cat
    for cote in "dg":
        tri = pieces.pop(f"bf_saumon_{cote}")
        del categories[f"bf_saumon_{cote}"]
        y = debut_saumon(tri)
        dessous, dessus = couper(tri, 1, y if cote == "d" else -y)
        pieces[f"bf_{cote}"], pieces[f"saumon_{cote}"] = (dessous, dessus) if cote == "d" else (dessus, dessous)
        categories[f"bf_{cote}"] = categories[f"saumon_{cote}"] = "imprime"
        print(f"BF / saumon {cote} coupés à |y| = {y:.2f} mm")
        pieces[f"film_{cote}"] = film(1 if cote == "d" else -1)
        categories[f"film_{cote}"] = "film"

    SORTIE.mkdir(parents=True, exist_ok=True)
    ecrire_glb(pieces, SORTIE / "avion.glb")

    infos, trajectoires = {}, {}
    print(f"\n{'pièce':15s} {'catégorie':13s} {'triangles':>9s}  centre x, y, z (mm)")
    for nom, tri in sorted(pieces.items()):
        centre = tri.reshape(-1, 3).mean(0)
        print(f"{nom:15s} {categories[nom]:13s} {len(tri):9d}  {centre.round(1)}")
        infos[nom] = {"categorie": categories[nom],
                      "eclate": vers_three(np.array(eclatement(nom, tri), float)).tolist()}
        if categories[nom] == "nervure":
            trajectoires[nom] = {"procede": "laser", "contours": trajectoire_laser(tri)}
        elif categories[nom] == "imprime":
            trajectoires[nom] = {"procede": "impression", **trajectoire_impression(nom, tri)}
    (SORTIE / "pieces.json").write_text(json.dumps(infos, ensure_ascii=False, indent=1))
    (SORTIE / "trajectoires.json").write_text(json.dumps(trajectoires, separators=(",", ":")))
    for f in ("avion.glb", "pieces.json", "trajectoires.json"):
        print(f"{f:18s} {(SORTIE / f).stat().st_size / 1e6:6.2f} Mo")


if __name__ == "__main__":
    main()

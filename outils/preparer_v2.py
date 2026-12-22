"""Prépare le modèle 3D de la V2 à partir des pièces imprimables (jumeau/pieces_v2.py).

Écrit avion.glb, pieces.json et trajectoires.json dans assets/modele/v2/, au même format que
preparer_modele.py. À lancer avec l'environnement Python du projet, depuis le dossier du site :

    ../.venv/bin/python outils/preparer_v2.py
"""
import json
import os
import sys

import numpy as np
import trimesh

import preparer_modele as pm

os.environ["AILE"] = "v2"
sys.path[:0] = [str(pm.PROJET / "jumeau"), str(pm.PROJET)]
import pieces_v2 as p2  # noqa: E402

SORTIE = pm.SITE / "assets" / "modele" / "v2"
DIAMETRE_AXE = 1.75
FIN_FILM, FIN_FILM_GOUV = 0.795, 0.70      # arrière du film, devant le BF puis devant la gouverne

# Décalages dans la vue éclatée (mm, repère CAO) ; côté droit, y est inversé à gauche.
ECLATE = {
    "corps_avant": (-60, 0, -110), "corps_arriere": (190, 0, -60), "capot": (-40, 0, 190),
    "bouchon": (190, 0, 110), "cle": (0, 0, 130), "clavette": (120, 45, 60),
    "batterie": (-80, 0, 90), "carte": (-20, 0, 250), "servo": (70, 0, 210),
    "longeron": (0, 40, 120), "rallonge": (0, 150, 120), "tenon": (-60, 190, 60), "axe": (70, 60, 60),
}


def triangles(solide):
    return np.asarray(p2.maillage(solide).triangles, float)


def bloc(centre, cotes):
    return np.asarray(trimesh.creation.box(cotes, trimesh.transformations.translation_matrix(centre)).triangles)


def film():
    """Extrados et intrados du film de la demi-aile droite, posés comme l'aile."""
    d = np.radians(p2.geo.DIEDRE)
    s = np.linspace(p2.S_CORPS, p2.S_BOUT, 46)
    tri = []
    for face, signe in ((0, 1), (1, -1)):
        grille = []
        for si in s:
            u = np.linspace(p2.F_BA, FIN_FILM_GOUV if si > p2.JOINT_BF else FIN_FILM, 30)
            q = p2.profil(si, u)[face]
            n = q[:, 1] + signe * pm.EPAISSEUR_FILM
            grille.append(np.column_stack([q[:, 0], si * np.cos(d) - n * np.sin(d), si * np.sin(d) + n * np.cos(d)]))
        g = np.array(grille)
        a, b, c, e = g[:-1, :-1], g[:-1, 1:], g[1:, 1:], g[1:, :-1]
        tri += [np.stack([a, b, c], 2).reshape(-1, 3, 3), np.stack([a, c, e], 2).reshape(-1, 3, 3)]
    return np.concatenate(tri)


def trajectoire(tri, bas):
    """Contours couche par couche dans l'orientation d'impression, rendus dans le repère de l'avion."""
    rot = trimesh.geometry.align_vectors(np.asarray(bas, float), (0, 0, -1))[:3, :3]
    t = pm.trajectoire_impression("", tri @ rot.T, couches=40)
    for c in t["couches"]:
        c["boucles"] = [np.round(np.array(b)[:, [2, 0, 1]] @ rot @ np.eye(3)[:, [1, 2, 0]], 1).tolist()
                        for b in c["boucles"] if len(b)]
    t["haut"] = pm.vers_three(-np.asarray(bas, float) / np.linalg.norm(bas)).round(5).tolist()
    del t["axe"]
    return t


def main():
    solides, tube = p2.toutes()
    noms = {"Cle_V": "cle", "Bouchon_trou": "bouchon", "capot": "capot",
            "Corps_avant": "corps_avant", "Corps_arriere": "corps_arriere"}
    paires = {"Tenon_saumon": "tenon", "clavette_corps": "clavette", "Rallonge_longeron": "rallonge"}
    pieces, cat, bas = {}, {}, {}
    for nom, (m, b, _) in solides.items():
        if nom in paires:
            for cote, q, v in (("d", m, b), ("g", p2.miroir(m), b * [1, -1, 1])):
                pieces[f"{paires[nom]}_{cote}"], bas[f"{paires[nom]}_{cote}"] = triangles(q), v
            continue
        if nom not in noms:                                   # BA_D_1 -> ba_d1, Saumon_D -> saumon_d
            f, cote, *rang = nom.lower().split("_")
            noms[nom] = f"{f}_{cote}{''.join(rang)}"
        pieces[noms[nom]], bas[noms[nom]] = triangles(m), b
    cat = dict.fromkeys(pieces, "imprime")

    fin = 24.5 + p2.L_TUBE_V1 * p2.LONGERON[1][1]
    autres = {"longeron": (tube.trim_by_plane((0, -1, 0), -fin), "achete"),
              "axe": (p2.pose_avion(p2.percage(p2.AXE, 319, 511.5, DIAMETRE_AXE)), "filament")}
    for k, n in enumerate(p2.nervures()[0], 1):
        autres[f"nervure{k}"] = (p2.pose_avion(n), "nervure")
    for nom, (m, c) in autres.items():
        for cote, q in (("d", m), ("g", p2.miroir(m))):
            cle = f"nervure_{cote}{nom[7:]}" if c == "nervure" else f"{nom}_{cote}"
            pieces[cle], cat[cle] = triangles(q), c
    f = film()
    pieces["film_d"], pieces["film_g"] = f, (f * [1, -1, 1])[:, ::-1]
    cat["film_d"] = cat["film_g"] = "film"

    v1 = pm.blocs(pm.lire_stl(pm.PROJET / "CATIA" / "photos" / "Avion.stl"))
    lo, hi = v1[26].reshape(-1, 3).min(0), v1[26].reshape(-1, 3).max(0)
    pieces["carte"] = v1[26] - (lo + hi) / 2 + [25.0, 0, 12.0]
    pieces["batterie"] = bloc((-38, 0, -3.5), (61.5, 25, 13))
    pieces["servo"] = bloc((72, 0, 6), (20, 5, 20))
    cat |= dict.fromkeys(("carte", "batterie", "servo"), "electronique")

    infos, traj = {}, {}
    contours = p2.nervures()[1]
    for nom, tri in sorted(pieces.items()):
        fam = nom if nom.startswith("corps_") else nom.split("_")[0]
        cote = -1 if "_g" in nom else 1
        if fam == "nervure":
            r = int(nom[-1])
            dec = (0, 40 + 25 * r, 60 + 12 * r)
            c = [np.vstack([q, q[:1]]) for q in sorted(contours[r - 1], key=len, reverse=True)]
            c.sort(key=lambda q: np.ptp(q[:, 0]), reverse=True)
            traj[nom] = {"procede": "laser", "contours": [pm.reechantillonner(q, 1.0).round(2).tolist() for q in c]}
        elif fam in ("ba", "bf", "gouverne"):
            x = {"ba": -150, "bf": 150, "gouverne": 230}[fam]
            dec = (x, {"1": 50, "2": 110}.get(nom[-1], 130), 0)
        else:
            dec = {"saumon": (40, 280, 30), "film": (0, 0, 0)}.get(fam) or ECLATE[fam]
        if cat[nom] == "imprime":
            traj[nom] = {"procede": "impression", **trajectoire(tri, bas[nom])}
        infos[nom] = {"categorie": cat[nom],
                      "eclate": pm.vers_three(np.array([dec[0], cote * dec[1], dec[2]], float)).tolist()}

    SORTIE.mkdir(parents=True, exist_ok=True)
    pm.ecrire_glb(pieces, SORTIE / "avion.glb")
    (SORTIE / "pieces.json").write_text(json.dumps(infos, ensure_ascii=False, indent=1))
    (SORTIE / "trajectoires.json").write_text(json.dumps(traj, separators=(",", ":")))
    print(f"{len(pieces)} pièces : {', '.join(sorted(pieces))}")
    for f in ("avion.glb", "pieces.json", "trajectoires.json"):
        print(f"{f:18s} {(SORTIE / f).stat().st_size / 1e6:6.2f} Mo")


if __name__ == "__main__":
    main()

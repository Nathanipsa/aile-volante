# Aile volante : site du projet

Site qui accompagne le rapport du projet d'aile volante (Aircraft Design & Rapid
Prototyping, IPSA). Deux boutons **V1** et **V2**, sur chaque page, choisissent la version
de l'avion (`?v=v1` ou `?v=v2` dans l'adresse pour un lien direct). On y trouve l'avion en 3D, sa vue éclatée pièce par pièce avec le
procédé de fabrication de chaque pièce, le montage, les essais en vol et le rapport.

Le site est **entièrement statique** : du HTML, du CSS et du JavaScript, sans étape de
compilation ni dépendance à installer. three.js est inclus dans `vendor/`. Aucune
ressource n'est chargée depuis un autre site, sauf les vidéos YouTube, et seulement
quand le visiteur clique dessus.

## Le voir en local

Les pages lisent des fichiers JSON : il faut les servir avec un serveur web. Ouvrir
`index.html` directement (`file://`) ne marche pas.

```sh
python3 -m http.server 8000
```

puis ouvrir <http://localhost:8000>.

## L'héberger

**GitHub Pages (gratuit)** : sur le dépôt GitHub, *Settings → Pages → Build and
deployment → Deploy from a branch*, branche `main`, dossier `/ (root)`. Le site est
publié à l'adresse `https://<compte>.github.io/<dépôt>/` en une minute environ.

**Sur son propre serveur** : copier tout le dossier dans la racine d'un serveur web
quelconque (nginx, Apache, Caddy…). Aucune configuration particulière n'est requise.
Exemple nginx :

```nginx
server {
    listen 80;
    server_name aile.example.org;
    root /var/www/aile-volante;
}
```

## Mettre à jour le contenu

| Quoi | Où |
|---|---|
| Rapport | déposer le PDF sous `rapport/rapport.pdf` |
| Vidéo du montage | `donnees/site.json`, champ `timelapse_youtube` (un par version) |
| Vols, vidéos et retours d'expérience | `donnees/v1/vols.json`, `donnees/v2/vols.json`, un objet par vol |
| Fiches des pièces (matériau, masse, réglages, pourquoi ce procédé) | `donnees/v1/pieces.json`, `donnees/v2/pieces.json` |

Les vidéos sont mises sur YouTube en **non répertoriée** ; on renseigne seulement leur
identifiant, la partie après `v=` dans l'adresse. Le texte `[À COMPLÉTER …]` ou
`[À CONFIRMER …]` s'affiche en rouge sur le site : il reste à remplir.

## Régénérer le modèle 3D

```sh
python3 outils/preparer_modele.py                    # V1, depuis la CAO CATIA
../.venv/bin/python outils/preparer_v2.py            # V2, depuis jumeau/pieces_v2.py
```

Le premier script écrit `assets/modele/v1/` et n'a besoin que de NumPy. Il lit `CATIA/photos/Avion.stl`, `nathan_central.stl`,
`geometrie.py` et `LA2573A.dat` dans le dossier parent du dépôt (chemins réglables par
`--stl` et `--central`). Il sépare l'avion en pièces, reconstruit le film
thermorétractable qui n'est pas dans la CAO, et précalcule les trajectoires du laser
et de la buse. Le second écrit `assets/modele/v2/` au même format, avec l'environnement
Python du projet. Pour ajouter une V3 : un dossier de plus dans `assets/modele/` et
`donnees/`, et son nom dans la liste `VERSIONS` de `js/version.js`.

## Contenu

```
index.html, montage.html, essais.html
css/site.css
js/        commun.js (effets communs), version.js (boutons V1 / V2), modele.js, scene.js (accueil 3D),
           fabrication.js (animations laser et impression), montage.js, essais.js
donnees/   contenu éditable (JSON), un dossier par version
assets/modele/v1, v2  avion.glb, pieces.json, trajectoires.json (générés)
vendor/three/   three.js r187 (licence MIT)
fonts/     Jost (licence SIL OFL)
outils/    preparer_modele.py (V1), preparer_v2.py (V2)
```

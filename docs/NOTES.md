# Labo Tycoon Helper — notes de dev (`main`)

Extension navigateur (Manifest V3) qui ajoute des aides au jeu **Labo Tycoon** du
site **SECtor** (`https://sector-production-b749.up.railway.app/`). Un `content_script`
s'injecte sur la page du jeu, **lit seulement ce que le jeu affiche** dans le DOM et
superpose ses propres éléments. Rien n'est envoyé au serveur ; aucune API interne du
jeu n'est appelée (le content script est dans un monde isolé et n'a pas accès aux
variables de la page).

## Fichiers

- `manifest.json` — MV3. Deux `content_scripts` : `game-bridge.js` (monde **MAIN**,
  `document_start`) puis `content.js` + `content.css` (monde isolé) sur l'URL du jeu.
  Permission `storage`. Icône microscope 🔬 (`icons/`). `version` doit rester
  **numérique** (Chrome refuse « 1.x-beta ») ; les libellés vont dans `version_name`
  (utilisé sur les branches `dev` / `feature/*`, pas sur `main`).
- `game-bridge.js` — petit pont dans le **monde principal** de la page. Enveloppe
  `WebSocket` (Proxy sur le constructeur) pour lire les trames entrantes du jeu,
  extraire l'état `view` et transmettre quelques champs (`stats`, `bits`, `rate`…) au
  content script via `postMessage`. **Lecture seule**, n'émet rien. Nécessaire car
  l'état `view` est enfermé dans une closure, inaccessible au content script isolé.
- `content.js` — toute la logique (IIFE). Sections : parsing/format, `update()` +
  sous-updaters (`updateRings`, `updateEtas`, `updateExtras`, `updateBuy`,
  `updateSablier`), achat rapide, réglages/popup, raccourci
  double-Ctrl. (`game-bridge.js` n'est plus utilisé par `content.js` depuis le retrait du compteur de missions.)
- `content.css` — styles, préfixe `.lte-`.
- `popup.html` / `popup.css` / `popup.js` — la popup de réglages.

## Faits du jeu découverts (importants pour la maintenance)

- **Croissance des prix : ×1,15 par machine** (constante `GROWTH`). **Mesurée**, pas
  supposée, en comparant les prix affichés en ×1 et ×10 sur plusieurs bâtiments.
  C'est la clé de plusieurs calculs (prix de l'unité suivante, prix d'un lot, achats
  rapides).
- **Le compteur de bits est arrondi** (« 3,1 Md »). On estime la vraie valeur
  (`readBits`) en l'interpolant au rythme courant et en la recalant à chaque
  changement du chiffre affiché.
- **Les clics automatiques ne sont pas comptés** dans les bits/s affichés par le jeu.
  On les lit sous la puce (`#tycClickVal`) et on les ajoute (`incomeRate`) partout où
  compte la vitesse de la cagnotte (ETA, « machines restantes », contours).
- **Paliers d'amélioration** : 1, 5, 25, 50, 100, 150 machines, puis ça **varie**
  au-delà de 150 (ex. 150 → 300). On lit les paliers exacts dans la section
  « Bientôt » (« 🔒 150 Raspberry Pi ») et on les **retient** (`chrome.storage`,
  clé `tiers`). `BASE_TIERS` sert de valeurs par défaut.
- **Synergies entre machines** : certaines améliorations relient deux machines
  (« Arduino +2 % par Raspberry Pi » = chaque Raspberry Pi possédé ajoute 2 % à la production
  de l'Arduino). Elles ne sont **nulle part dans l'onglet Labo** : seulement un 🔗 sur la carte
  et le détail dans la **fiche** de la machine (`machineDialog`), **côté machine qui reçoit**.
  Dans l'état `view` : `buildings[].syn` = `[{ emoji, name, pct, n }]`, où `name` est la machine
  **source**, `pct` est déjà en % et `n` = nombre de machines sources possédées. Lu via
  `game-bridge.js`. Les bonus s'**additionnent** : production = base × (1 + Σ pct × n), vérifié
  sur une partie réelle (un achat de 10 FPGA a fait passer la Carte STM32 de 635 275,5 à
  698 803,0 bits/s, exactement les +2 % × 10 attendus) ; en divisant chaque production par son
  facteur de synergie on retombe sur des bases rondes (×20, ×160, ×940… l'Arduino).
  Le **« +X/s » du bouton d'achat vaut `b.each × quantité`** : la production de la machine
  achetée seulement, synergies données aux autres exclues.
- **Plafond hors ligne** : base **12 h** (phrase en dur « seules les 12 premières
  heures comptent » du message « Pendant ton absence »). On y **ajoute** les bonus
  obtenus (améliorations, R&D, composants « Production hors ligne : +N h »).
- **Ancres DOM** : `#tycBits`, `#tycRate`, `#tycClickVal`, `#tycBuildings`,
  `.tyc-b[data-b]` (→ `.tyc-cnt`, `.tyc-each`, `.tyc-bt b`, `.tyc-buy` →
  `.tyc-buyc`/`.tyc-buyl`), `#tycBuyN [data-tyc-n]`, `#tycCoffee`,
  `#tycUpgrades .tyc-u[data-cost]`, `#tycChip` + `.tyc-pins`.
  Onglets : `[data-tyc-tab]` (`labo`, `upg`, `quest`, `dip`…).
- **Améliorations (onglet Améliorer, `[data-tyc-tab="upg"]`)** : cartes
  `button.tyc-u`. Classes : `ready` = débloquée (section « Disponibles »), `ok` =
  payable tout de suite, `locked` = bloquée par un **nombre de machines** (section
  « Bientôt », pas de temps). `data-cost` = coût **exact** en bits. Une carte
  « Disponibles » peut n'avoir **aucun** `data-cost` (ex. « Subvention ») → ignorée.
- **Compteur de missions caché** : le nombre de missions réussies **n'est nulle part
  dans le DOM** (ni l'onglet Missions, ni les cartes de succès). Il vit dans l'état
  `view` envoyé par **WebSocket** (socket.io) : `view.stats.missions`. Trame typique
  `4330[{…,"view":{…}}]` (préfixe engine.io/socket.io puis tableau JSON). On la lit via
  `game-bridge.js`. Succès visé : carte `.tyc-a` titre « Réussir 100 missions »
  (« Major de promo »), `.got` quand obtenu.

## Saison 2 (nov. 2026) — ce qui a changé côté DOM

- **`.tyc-each` (« +X/s chacun ») a disparu** : sans lui, les 3 indicateurs restaient à « — ».
  Le jeu écrit désormais **dans le bouton d'achat** ce que rapporte l'achat : `.tyc-buyg` = « +66/s »
  (production par machine × quantité choisie, y compris pour une machine pas encore possédée).
  C'est ce qu'on lit en priorité (`gain`). Replis si le texte n'est pas encore rempli : `.tyc-each`,
  puis total ÷ nombre (ligne `.tyc-bt .muted.small` = « 102/s · 0 % »).
- **Palier suivant lu dans le DOM** : `.tyc-tiert` = « 25 / 50 → « … » ×2 » → cible exacte
  (`domTier`). « disponible dans Améliorer » = palier déjà atteint → pas de « N restantes ».
  `BASE_TIERS` / paliers appris ne servent plus que si le jeu n'affiche pas cette ligne.
- **Croissance des prix toujours ×1,15** (re-mesurée sur ×10 et ×100). Nouveau bouton **×100**.
- **`#tycBits` est un odomètre** (`<span class="d">` par chiffre) : `textContent` reste « 67,9 M ».
- **Barre du bas mobile** : `#tycDockBits` / `#tycDockRate` (masquée sur grand écran). Les bits/s
  des clics auto y sont aussi affichés.
- **Le jeu affiche son propre temps d'achat** (`.tyc-buyt`, « dans 12 s ») dans le bouton.
  Depuis 2.0.4, notre `⏳` (réglage `eta`) **reprend cette valeur native** (plus précise) et
  `.tyc-buyt` est masqué dans le bouton (CSS `.lte-eta-on .tyc-buyt`). Repli sur notre calcul
  si l'élément natif est absent.
- **Mode d'achat par défaut (2.0.5)** : au premier affichage de la barre `#tycBuyN` (une fois par chargement de page),
  `applyDefaultBuyMode` clique « Max » (`data-tyc-n="max"`, sous la garde `buying`) et active « → palier ».
- **Défilement dans `#panelBody`** (sa barre mange ~15 px) : `fitColumns` mesure sa largeur utile.
- Sablier des améliorations : texte seul (plus de fond ni de contour jaune).
- **Clics** : `#tycClickVal` garde le format « +X par clic · 🐒 N clics/s auto ».

## Fonctionnalités (état actuel)

Chaque réglage est masquable dans la popup ; « Tout activer » et un **double-appui
sur Ctrl** basculent tout. Réglages dans `chrome.storage.local`, appliqués **en
direct** (sans recharger).

1. **Indicateurs (3 colonnes à droite des prix)** — réglage `indicators` :
   - **Prix d'1 bit/s** = prix ÷ production. C'est aussi le temps de remboursement en
     secondes. Échelle de couleurs (vert = meilleur) + ★.
   - **Hausse de la prod** = production ajoutée ÷ production totale, en %. Échelle de
     **bleu** (clair → foncé) + ★ sur la plus forte.
   - **Prix d'1 % de hausse** = prix d'1 bit/s ÷ hausse %. Échelle de couleurs + ★.
   - Titres de colonnes centrés ; valeurs centrées sous les titres ; les cartes se
     rétrécissent si les colonnes dépassent de l'écran.
2. **Machines restantes avant le prochain palier** — « (N restantes · prix) » après
   le nom, coloré selon le **temps pour pouvoir les payer**.
3. **Contours des boutons d'achat** (Labo + Améliorer) — réglage `rings` : se
   remplissent selon cagnotte ÷ prix, partent du milieu en haut, disparaissent quand
   c'est achetable, s'effacent d'un coup quand ça recule, animation de remplissage à
   l'ouverture d'un onglet. En mode **Max**, le contour montre la progression vers
   l'unité suivante.
4. **Stats du panneau de gauche** — réglage `stats` : « Hors ligne max » (12 h +
   bonus, ≈ bits produits) et « Machines » (nombre total de machines du labo). Les bits/s
   des **clics auto** sont affichés à côté des bits/s du jeu.
5. **Décompte avant achat (machines)** — réglage `eta` : « ⏳ m:ss » à gauche du
   bouton des machines pas encore achetables (onglet Labo).
6. **Achat rapide** — réglage `buy` : bouton **→ palier** dans la barre de quantité
   (achète jusqu'au prochain palier de la machine cliquée). Mode global comme
   ×1/×10/Max. En DOM pur : on force ×1 et on clique le vrai bouton d'achat N fois,
   puis on restaure le mode. *(Le bouton ×11 a existé puis a été retiré — voir plus
   bas.)*
7. **Flèches de synergie** — réglage `arrows` : dans l'onglet Labo, une flèche courbe par lien,
   dans une **gouttière ajoutée à gauche des cartes**, de la machine **source** vers celle qu'elle
   augmente, avec le bonus **par unité** sur une pastille (« +2 % ») et le total au survol.
   Largeur de la gouttière : `ARROW_GUTTER` (56 px) + `ARROW_DEPTH` par niveau de profondeur.
   Les liens relient presque toujours deux cartes voisines ; un lien plus long s'enfonce
   davantage dans la gouttière pour ne pas croiser les autres, et son étiquette est décalée
   verticalement si elle tombe sur celle d'un lien court (sa courbe y est quasi verticale, donc
   l'étiquette reste collée au trait). Sans données du bridge, rien n'est dessiné.
8. **Sablier des améliorations** — réglage `sablier` : pastille « ⏳ h:mm:ss » en haut
   à droite de chaque amélioration **disponible** mais pas encore payable (onglet
   Améliorer). Temps = (coût `data-cost` − bits) ÷ rythme, comme l'ETA des machines.
   Les cartes payables (`ok`) et bloquées (`locked`, par nombre de machines) n'en ont
   pas.

## Points de doute / questionnements — **résolus**

- **Choisir un achat.** La 1ʳᵉ colonne seule classe en tête des achats « rentables »
  mais inutiles (un Arduino ne coûte rien mais n'ajoute presque rien). La 2ᵉ montre
  l'impact, la 3ᵉ combine les deux → c'est **la 3ᵉ** qui donne la meilleure décision.
  **Attention** : sa valeur dépend du lot sélectionné (×1/×10/Max) — comparer les
  machines **dans le même mode**.
- **Comment montrer les synergies (2.1.0).** Trois pistes maquettées : **A** gouttière à gauche
  avec une flèche par lien, **B** pastille posée dans l'écart entre deux cartes, **C** rien par
  défaut et le lien qui s'allume au survol. **A retenu** : l'intérêt est de lire la chaîne d'un
  coup d'œil, ce que C interdit. Coût : ~56 px pris à gauche, qui s'ajoutent aux colonnes à
  droite — `fitColumns` rétrécit les cartes d'autant sur écran étroit.
- **Compter les synergies dans les 3 colonnes** : fait puis **abandonné** (branche supprimée).
  Le gain d'un achat devenait production propre + ce qu'il rapporte aux autres machines ; c'était
  juste (validé au chiffre près) mais l'auteur a préféré montrer les liens plutôt que les fondre
  dans les chiffres. Les colonnes restent donc sur la seule production de la machine achetée.
- **Colonne « Rentabilisé dans »** (attente + remboursement) : ajoutée puis
  **retirée** car elle faisait doublon avec « Prix d'1 bit/s » pour tout ce qui est
  achetable.
- **Hausse en bleu, pas rouge/vert** : le rouge/vert veut dire « bon/mauvais achat »
  ailleurs ; une grosse hausse n'est pas forcément un bon achat → on évite la
  contradiction de couleurs.
- **Optimum ≈ 11 machines** : exploré sur la branche `feature/graphe-prix-1pct` (un
  graphe dans l'info-bulle de la 3ᵉ colonne). Le creux est **toujours ~11**, quelle
  que soit la machine : c'est une propriété mathématique de la croissance ×1,15 et de
  la formule de la 3ᵉ colonne, pas du jeu. Avait motivé un bouton **×11**, finalement
  **retiré** (demande de l'auteur) ; seul **→ palier** reste.
- **Trouver le compteur de missions.** Introuvable dans le DOM (onglet Missions, cartes
  de succès, globals de page, REST). **Résolu** en interceptant la **WebSocket** du
  jeu : on patche le constructeur `WebSocket` (Proxy) au plus tôt (`document_start`,
  monde MAIN) et on écoute `message`. L'état `view` y arrive en entier (`view.stats` =
  `{missions, clicks, coffees, bought, …}`). Parser validé en live : `missions` = 83.
  Le patch de `WebSocket.prototype.send` (pour attraper l'instance) marche aussi mais
  **rate le socket déjà ouvert** si injecté trop tard — d'où le `document_start`.
- **Achat de N** : le jeu n'expose pas d'API ; seul `S.buyN` (1/10/Max) pilote la
  quantité. On force ×1 et on clique N fois le vrai bouton (vérifié en live :
  interception d'un clic en phase capture + `stopImmediatePropagation`, puis clics
  programmés non interceptés via une garde `buying`).
- **Signatures Git** : commits signés → **Verified** sur GitHub ; l'auteur reste
  Claude via `Co-Authored-By`.

## Questions en cours / non faites

- **Production hors ligne = estimation.** Base 12 h issue d'un texte d'UI ; on suppose
  un plein régime hors ligne, **non confirmé serveur**. À vérifier via la popup
  « Pendant ton absence » au retour.
- **Achats rapides** : on envoie jusqu'à N achats même si la cagnotte ne suffit pas
  (le serveur rejette les excédentaires). On pourrait **plafonner** au nombre
  réellement payable.
- **Mobile** : Chrome Android ne supporte pas les extensions. Portage possible en
  **userscript** (Tampermonkey / Userscripts iOS) mais il faudrait **revoir la mise
  en page** (les indicateurs vivent dans la marge droite, absente sur petit écran).
- **Publication store** : possible — Chrome Web Store (5 $ une fois, visibilité
  « non répertoriée »), Firefox (gratuit, signé). **Prévenir l'auteur du jeu** (une
  maj du site casse l'extension). C'est une **aide, pas de la triche** (lecture de ce
  qui est affiché, aucun impact caché).

## Branches

- `main` — version stable décrite ici.
- `feature/graphe-prix-1pct` — graphe dans l'info-bulle « Prix d'1 % » (illustre
  surtout l'optimum ≈ 11, un artefact de formule). **Non fusionnée.**
- `dev` — farce visuelle à usage privé ; voir `docs/NOTES-dev.md` **sur `dev`**.
  **Pas destinée à être fusionnée** dans `main`.

## Installer (dev)

`chrome://extensions` → activer le mode développeur → « Charger l'extension non
empaquetée » → choisir le dossier. Recharger (↻) après un `git pull`, puis recharger
la page du jeu. Firefox : l'extension doit être signée par addons.mozilla.org.

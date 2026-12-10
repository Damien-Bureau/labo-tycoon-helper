// Labo Tycoon Helper
// Ajoute à droite de chaque prix (onglet Labo) le ratio prix ÷ production
// (prix du lot ÷ bits/s gagnés par ce lot). Plus c'est petit, mieux c'est.
// Puis la hausse de production (en %) qu'apporterait l'achat,
// puis un 3e indicateur : prix d'un bit/s ÷ hausse %.
// Couleur : vert = meilleur achat du moment, rouge = le plus cher relativement.
// Le contour de chaque bouton d'achat (onglets Labo et Améliorer) se remplit selon cagnotte ÷ prix.
(() => {
  'use strict';

  // Mêmes unités que le jeu (tycoon.js → UNITS), par paliers de 1000.
  const UNITS = { '': 1, k: 1e3, M: 1e6, Md: 1e9, Bn: 1e12, Bd: 1e15, Tn: 1e18, Td: 1e21, Qn: 1e24, Qd: 1e27, Sx: 1e30, Sp: 1e33 };

  /** "19,4 Bn" → 1.94e13 ; "+2,8 k/s chacun" → 2800 ; "12 345" → 12345 */
  function parseNum(text) {
    if (!text) return NaN;
    const m = String(text)
      .replace(/[\s  ]+(?=\d)/g, '') // espaces de milliers (toLocaleString fr)
      .match(/(-?\d+(?:[.,]\d+)?)\s*([A-Za-z]*)/);
    if (!m) return NaN;
    const mult = UNITS[m[2]];
    if (mult === undefined) return NaN;
    return parseFloat(m[1].replace(',', '.')) * mult;
  }

  /** "×1" → 1, "×10" → 10, "Max (37)" → 37, "Max" → 1 */
  function parseQty(label) {
    const m = String(label || '').match(/(\d+)/);
    return m ? Math.max(1, parseInt(m[1], 10)) : 1;
  }

  function fmtDuration(sec) {
    if (!isFinite(sec) || sec < 0) return '—';
    if (sec < 1) return '< 1 s';
    if (sec < 59.5) return `${Math.round(sec)} s`;
    const totalS = Math.round(sec);                       // arrondi d'abord : jamais « 9 min 60 »
    if (totalS < 3600) { const m = Math.floor(totalS / 60), s = totalS % 60; return s ? `${m} min ${String(s).padStart(2, '0')}` : `${m} min`; }
    const totalM = Math.round(sec / 60);
    if (totalM < 24 * 60) { const h = Math.floor(totalM / 60), m = totalM % 60; return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`; }
    const totalH = Math.round(sec / 3600);
    if (totalH < 365 * 24) { const d = Math.floor(totalH / 24), h = totalH % 24; return h ? `${d} j ${h} h` : `${d} j`; }
    const y = sec / (365 * 86400);
    if (y < 10) return `${y.toFixed(1).replace('.', ',')} ans`;
    if (y < 1e6) return `${Math.round(y).toLocaleString('fr-FR')} ans`;
    return '∞';
  }

  /** Même format que le jeu : 344, 1,2 k, 6,9 Md… */
  const UNIT_NAMES = Object.keys(UNITS);
  function fmt(n) {
    if (!isFinite(n)) return '∞';
    if (Math.abs(n) < 1000) return Math.abs(n) < 10 && n % 1 ? n.toFixed(1).replace('.', ',') : String(Math.floor(n));
    let i = 0;
    while (Math.abs(n) >= 1000 && i < UNIT_NAMES.length - 1) { n /= 1000; i++; }
    const s = n >= 100 ? Math.floor(n).toString() : (Math.floor(n * 10) / 10).toFixed(1).replace('.', ',').replace(/,0$/, '');
    return `${s} ${UNIT_NAMES[i]}`;
  }

  /** 0,0004 → "<0,001" ; 0,00264 → "0,0026" ; 0,973 → "0,97" ; 3,45 → "3,5" ; 27,8 → "28" */
  function fmtPct(p) {
    if (p < 0.001) return '<0,001';
    if (p < 1) return p.toLocaleString('fr-FR', { maximumSignificantDigits: 2 });
    if (p < 10) return p.toFixed(1).replace('.', ',');
    return Math.round(p).toLocaleString('fr-FR');
  }

  /** Écart à l'optimum en ordres de grandeur → classe de couleur. */
  function tier(gapLog10) {
    if (gapLog10 < 0.05) return 'lte-best';
    if (gapLog10 < 0.3) return 'lte-good';
    if (gapLog10 < 1) return 'lte-mid';
    if (gapLog10 < 2) return 'lte-bad';
    return 'lte-awful';
  }

  const TIERS = ['lte-best', 'lte-good', 'lte-mid', 'lte-bad', 'lte-awful'];

  /* ---- Synergies entre machines : « qui augmente qui » ----
   * Certaines améliorations relient deux machines (« Arduino +2 % par Raspberry Pi » : chaque
   * Raspberry Pi possédé ajoute 2 % à la production de l'Arduino). Ces liens ne sont NULLE PART
   * dans l'onglet Labo — seulement un 🔗 sur la carte et le détail dans la fiche de la machine,
   * côté machine qui REÇOIT. game-bridge.js les lit dans l'état « view » des trames WebSocket
   * (buildings[].syn = [{ name, pct, n }], name = la machine SOURCE) et nous les transmet.
   * On les retourne ici en liens source → cible, le sens des flèches. */
  let synLinks = []; // [{ from, to, pct, n, nomFrom, nomTo }]

  function readSynergies(buildings) {
    const idOf = new Map(buildings.map((b) => [b.name, b.id]));
    const links = [];
    for (const b of buildings) {
      if (!Array.isArray(b.syn)) continue;
      for (const x of b.syn) {
        const from = idOf.get(x.name), pct = Number(x.pct) || 0;
        if (!from || from === b.id || !pct) continue;
        links.push({ from, to: b.id, pct, n: Number(x.n) || 0, nomFrom: x.name, nomTo: b.name });
      }
    }
    synLinks = links;
  }

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.origin !== location.origin) return;
    const d = ev.data;
    if (!d || d.__lteGame !== 1 || !Array.isArray(d.buildings)) return;
    readSynergies(d.buildings);
    if (running && cfg.arrows) updateArrows(); // l'état arrive toutes les ~10 s et à chaque action
  });

  /** Comme le jeu : « 2 % », mais « 2,5 % » si besoin. */
  const fmtSyn = (p) => (p % 1 ? p.toFixed(1).replace('.', ',') : String(p));

  /* ---- Flèches de synergie (onglet Labo) ----
   * Une flèche courbe par lien, dans une gouttière ajoutée à gauche des cartes, de la machine
   * source vers celle qu'elle augmente, étiquetée du bonus par unité.
   * Les liens relient en général deux cartes voisines ; pour les liens plus longs, la courbe
   * s'enfonce davantage dans la gouttière (profondeur), qui s'élargit d'autant, pour que deux
   * flèches ne se superposent pas. */
  const ARROW_GUTTER = 56, ARROW_DEPTH = 12, ARROW_MAXD = 3;

  function updateArrows() {
    const list = document.getElementById('tycBuildings');
    if (!cfg.arrows || !list || document.hidden || !list.offsetParent) return removeArrows();
    const rows = new Map();
    for (const row of list.querySelectorAll('.tyc-b[data-b]')) rows.set(row.dataset.b, row);
    const order = [...rows.keys()];
    const links = synLinks.filter((l) => rows.has(l.from) && rows.has(l.to));
    if (!links.length) return removeArrows(); // pas encore de synergie, ou état pas encore reçu

    const depth = (l) => Math.min(ARROW_MAXD, Math.abs(order.indexOf(l.from) - order.indexOf(l.to)));
    const maxD = Math.max(...links.map(depth));
    const gutter = ARROW_GUTTER + (maxD - 1) * ARROW_DEPTH;
    list.classList.add('lte-arrows-on');
    if (list.style.getPropertyValue('--lte-gutter') !== `${gutter}px`) list.style.setProperty('--lte-gutter', `${gutter}px`);

    // Mesure APRÈS la gouttière (les cartes ont bougé) : milieu vertical de chaque carte.
    const top = list.getBoundingClientRect().top;
    const midOf = (id) => { const r = rows.get(id).getBoundingClientRect(); return Math.round(r.top - top + r.height / 2); };
    const traces = links.map((l) => {
      const sy = midOf(l.from), ty = midOf(l.to), d = depth(l), cx = 14 + (maxD - d) * ARROW_DEPTH;
      const txt = `+${fmtSyn(l.pct)} %`, w = 22 + txt.length * 6;
      return { l, sy, ty, d, cx, txt, w, x0: cx - 6, x1: cx - 6 + w, y: (sy + ty) / 2 };
    });
    // Deux liens de longueurs différentes peuvent avoir le même milieu : on décale l'étiquette du
    // plus long, dont la courbe est quasi verticale à cet endroit (elle reste donc collée au trait).
    const posees = [];
    for (const t of [...traces].sort((a, b) => a.d - b.d)) {
      for (let i = 0; i < 4 && posees.some((p) => Math.abs(p.y - t.y) < 24 && p.x0 < t.x1 && t.x0 < p.x1); i++) t.y += 24;
      posees.push(t);
    }
    const parts = traces.map(({ l, sy, ty, cx, txt, w, x0, y }) => {
      const info = `Chaque ${l.nomFrom} ajoute ${txt} à la production : ${l.nomTo}\n` +
        `Tu en as ${l.n} → +${fmtSyn(l.pct * l.n)} % au total`;
      return `<g><title>${esc(info)}</title>` +
        `<path d="M${gutter},${sy} C${cx},${sy} ${cx},${ty} ${gutter},${ty}" fill="none" marker-end="url(#lteArrowHead)"/>` +
        `<rect class="lte-ar-pill" x="${x0}" y="${y - 11}" width="${w}" height="22" rx="11"/>` +
        `<text x="${x0 + w / 2}" y="${y + 4}" text-anchor="middle">${esc(txt)}</text></g>`;
    });
    const key = `${gutter}|${parts.join('')}`;
    let svg = list.querySelector(':scope > .lte-arrows');
    if (svg && svg.dataset.key === key) return;
    if (!svg) {
      svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'lte-arrows');
      list.appendChild(svg);
    }
    svg.dataset.key = key;
    svg.innerHTML =
      `<defs><marker id="lteArrowHead" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto">` +
      `<path d="M0,0 L10,5 L0,10 z"/></marker></defs>${parts.join('')}`;
  }

  /** Échappe le texte injecté en SVG (noms de machines venant du jeu). */
  function esc(t) {
    return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function update() {
    updateExtras();
    updateBuy();
    updateSablier();
    updateArrows();
    const list = document.getElementById('tycBuildings');
    if (!cfg.indicators || !list || document.hidden || !list.offsetParent) { updateRings(); updateEtas(); return; } // indicateurs masqués / Labo non affiché

    const rows = [];
    let base = 0; // production de base = somme des bits/s de chaque bâtiment (hors bonus temporaires)
    for (const row of list.querySelectorAll('.tyc-b[data-b]')) {
      const cost = parseNum(row.querySelector('.tyc-buyc')?.textContent);
      const qty = parseQty(row.querySelector('.tyc-buyl')?.textContent);
      const count = Number((row.querySelector('.tyc-cnt')?.textContent || '').trim()) || 0;
      const total = count ? parseNum(row.querySelector('.tyc-bt .muted.small')?.textContent) : 0;
      if (isFinite(total)) base += total;
      const name = (row.querySelector('.tyc-bt b')?.firstChild?.textContent || '').trim();
      // Gain de l'achat (bits/s ajoutés). Saison 2 : « +X/s chacun » (.tyc-each) a disparu ; le jeu écrit
      // lui-même dans le bouton d'achat ce que rapporte l'achat (« +66/s » = chacun × quantité, .tyc-buyg),
      // y compris pour les machines qu'on n'a pas encore. On s'en sert en priorité ; sinon (texte pas
      // encore rempli, ancien jeu) : .tyc-each, puis total ÷ nombre.
      let gain = parseNum(row.querySelector('.tyc-buyg')?.textContent);
      let each = gain / qty;
      if (!(gain > 0)) {
        each = parseNum(row.querySelector('.tyc-each')?.textContent);
        if (!isFinite(each) && count > 0 && isFinite(total)) each = total / count;
        gain = each * qty;
      }
      const ratio = gain > 0 && cost > 0 ? gain / cost : NaN; // (bits/s) par bit dépensé
      const unit = isFinite(cost) ? (cost * (GROWTH - 1)) / (GROWTH ** qty - 1) : NaN; // prix du prochain bâtiment
      rows.push({ row, name, count, each, cost, qty, gain, ratio, unit });
    }

    // Indicateurs par ligne :
    //   pct   = hausse de production (%)           — plus grand = mieux
    //   score = (prix ÷ production) ÷ pct          — plus petit = mieux
    for (const r of rows) {
      r.pct = isFinite(r.gain) && r.gain > 0 && base > 0 ? (r.gain / base) * 100 : NaN;
      r.score = isFinite(r.pct) && r.pct > 0 && isFinite(r.ratio) ? 1 / r.ratio / r.pct : NaN;
    }
    const bits = readBits();
    const income = incomeRate(); // production (café compris) + clics auto : vitesse de la cagnotte
    const maxOf = (k) => Math.max(0, ...rows.map((r) => (isFinite(r[k]) ? r[k] : 0)));
    const minOf = (k) => Math.min(...rows.map((r) => (isFinite(r[k]) && r[k] > 0 ? r[k] : Infinity)));
    const best = maxOf('ratio'), bestPct = maxOf('pct');
    const bestScore = minOf('score');
    const tiers = readTiers();

    // Titres des colonnes, au-dessus de la première ligne
    if (rows[0] && rows[0].row.querySelector(':scope > .lte-head')?.children.length !== 3) {
      list.querySelectorAll('.lte-head').forEach((el) => el.remove());
      const head = document.createElement('span');
      head.className = 'lte-head';
      head.innerHTML = '<span>Prix d’1 bit/s</span><span>Hausse de<br>la prod</span><span>Prix d’1 % de hausse</span>';
      rows[0].row.appendChild(head);
    }

    for (const r of rows) {
      let side = r.row.querySelector(':scope > .lte-side');
      if (!side || side.children.length !== 3) {
        side?.remove();
        side = document.createElement('span');
        side.className = 'lte-side';
        side.innerHTML = '<span class="lte-badge"></span><span class="lte-pct"></span><span class="lte-score"></span>';
        r.row.appendChild(side);
        r.row.classList.add('lte-on');
      }
      const [badge, pctEl, scoreEl] = side.children;

      // 1) Ratio prix ÷ production (plus petit = meilleur)
      let text = '—', cls = 'lte-na', title = 'Impossible de lire le prix ou la production';
      if (isFinite(r.ratio) && best > 0) {
        const pp = 1 / r.ratio;
        cls = tier(Math.log10(best / r.ratio));
        text = cls === 'lte-best' ? `${fmt(pp)} ★` : fmt(pp); // ★ = à moins de ~12 % du meilleur
        title =
          `Prix ÷ production = ${fmt(r.cost)} ÷ ${fmt(r.gain)}/s = ${fmt(pp)}\n` +
          `(plus c'est petit, plus c'est rentable — ≈ ${fmtDuration(pp)} pour rembourser l'achat)`;
      }
      setText(badge, text, title);
      setTier(badge, cls);

      // 2) Hausse de production apportée par l'achat (plus grand = meilleur)
      let pText = '—', pTitle = 'Production actuelle inconnue';
      if (isFinite(r.pct)) {
        pText = `+${fmtPct(r.pct)} %${r.pct >= bestPct ? ' ★' : ''}`;
        pTitle = `Hausse de production = ${fmt(r.gain)}/s ÷ ${fmt(base)}/s = +${fmtPct(r.pct)} %\n(production de base, hors café / événements temporaires)`;
      }
      setText(pctEl, pText, pTitle);
      const blue = isFinite(r.pct) && bestPct > 0 ? blueScale(r.pct / bestPct) : '';
      if (pctEl.style.color !== blue) pctEl.style.color = blue;

      // 3) Prix d'un bit/s ÷ hausse % (plus petit = meilleur)
      let sText = '—', sCls = 'lte-na', sTitle = 'Indicateurs 1 ou 2 indisponibles';
      if (isFinite(r.score) && r.score > 0 && isFinite(bestScore)) {
        sCls = tier(Math.log10(r.score / bestScore));
        sText = `${fmt(r.score)}${sCls === 'lte-best' ? ' ★' : ''}`;
        sTitle =
          `Prix d'un bit/s ÷ hausse % = ${fmt(1 / r.ratio)} ÷ ${fmtPct(r.pct)} = ${fmt(r.score)}\n` +
          `(plus c'est petit, mieux c'est)`;
      }
      setText(scoreEl, sText, sTitle);
      setTier(scoreEl, sCls);

      // Machines restantes avant la prochaine amélioration (après le nom)
      updateNextTier(r, tiers, bits, income);
    }
    fitColumns(list, rows[0]);
    updateRings();
    updateEtas();
  }

  /* ---- Panneau de gauche : durée hors ligne max et nombre de machines ----
   * Hors ligne : le serveur n'envoie pas le maximum. Base 12 h (message « Pendant ton absence » du jeu)
   * + bonus obtenus : améliorations installées, R&D terminées, composants trouvés (« Production hors ligne : +N h »).
   * Machines : somme des compteurs de chaque machine du Labo.
   * Réglage « stats » de la popup. */
  const OFFLINE_BASE_H = 12;
  let extrasAt = 0;
  let lastMachines = null; // { total, kinds } — dernière valeur lue
  function updateExtras() {
    if (!cfg.stats || document.hidden) return;
    const now = performance.now();
    if (now - extrasAt < 1000) return; // 1 fois par seconde suffit
    extrasAt = now;
    const mini = document.getElementById('tycMini');
    if (!mini) return;
    let box = mini.parentElement.querySelector(':scope > .lte-extra');
    if (!box) {
      box = document.createElement('div');
      box.className = 'tyc-mini lte-extra';
      box.innerHTML =
        '<div title=""><span class="muted small">Hors ligne max</span><b></b><span class="muted small"></span></div>' +
        '<div title=""><span class="muted small">Machines</span><b></b><span class="muted small"></span></div>';
      mini.after(box);
    }
    const [off, mach] = box.children;

    // Hors ligne
    const bonus = [];
    const add = (label, text) => {
      const m = /Production hors ligne\s*:\s*\+\s*(\d+(?:[.,]\d+)?)\s*h/i.exec(text || '');
      if (m) bonus.push({ label, h: parseFloat(m[1].replace(',', '.')) });
    };
    for (const el of document.querySelectorAll('#tycUpgrades .tyc-owned [title]')) add(el.title.split(' — ')[0], el.title);
    for (const el of document.querySelectorAll('.tyc-rdn.owned')) add(el.querySelector('b')?.textContent || 'R&D', el.textContent);
    for (const el of document.querySelectorAll('.tyc-a.got')) add(el.querySelector('b')?.textContent || 'Composant', el.title);
    const extra = bonus.reduce((t, b) => t + b.h, 0);
    const hours = OFFLINE_BASE_H + extra;
    const fmtH = (h) => `${String(Math.round(h * 10) / 10).replace('.', ',')} h`;
    // Bits produits pendant ce temps : production de base (sans café ni événement, qui ne durent pas)
    let base = 0;
    for (const row of document.querySelectorAll('#tycBuildings .tyc-b[data-b]')) {
      if (!(row.querySelector('.tyc-cnt')?.textContent || '').trim()) continue;
      const tot = parseNum(row.querySelector('.tyc-bt .muted.small')?.textContent);
      if (isFinite(tot)) base += tot;
    }
    const offBits = base * hours * 3600;
    setText(off.querySelector('b'), fmtH(hours), '');
    setText(off.lastChild, base > 0 ? `≈ ${fmt(offBits)} bits` : `${fmtH(OFFLINE_BASE_H)} + ${fmtH(extra)} de bonus`, '');
    off.title =
      `Production hors ligne maximale (estimée) : ${fmtH(hours)}` +
      (base > 0 ? `\n≈ ${fmt(offBits)} bits à ${fmt(base)} bits/s (production de base, sans café ni événement)` : '') +
      `\n\n• Base : ${fmtH(OFFLINE_BASE_H)}\n` +
      bonus.map((b) => `• ${b.label} : +${fmtH(b.h)}`).join('\n') +
      '\n\nLa base de 12 h vient du message « Pendant ton absence » du jeu ; le serveur ne donne pas le total.';

    // Machines : nombre total, toutes machines confondues (somme des compteurs .tyc-cnt du Labo)
    let totalMachines = 0, kinds = 0;
    for (const row of document.querySelectorAll('#tycBuildings .tyc-b[data-b]')) {
      const n = Number((row.querySelector('.tyc-cnt')?.textContent || '').trim()) || 0;
      if (n > 0) { totalMachines += n; kinds++; }
    }
    if (totalMachines > 0) lastMachines = { total: totalMachines, kinds };
    const mc = lastMachines; // garde la dernière valeur si le Labo n'est pas affiché
    setText(mach.querySelector('b'), mc ? mc.total.toLocaleString('fr-FR') : '—', '');
    setText(mach.lastChild, mc ? `${mc.kinds} type${mc.kinds > 1 ? 's' : ''}` : 'dans le labo', '');
    mach.title = mc ? `Nombre total de machines dans le labo : ${mc.total}\nRéparties sur ${mc.kinds} type${mc.kinds > 1 ? 's' : ''} de machine` : '';

    updateClickRate();
  }

  /** À côté des bits/s du jeu : bits/s des clics auto, sur sa propre ligne sous « 462 k bits/s » (compteur
   *  principal) et dans la barre du bas mobile. Le jeu ne les compte pas dans ses bits/s. */
  function updateClickRate() {
    const clicks = autoClickRate();
    const prod = parseNum(document.getElementById('tycRate')?.textContent) || 0;
    const targets = [
      [document.getElementById('tycRate')?.parentElement, 'lte-clickrate'],
      [document.getElementById('tycDockRate')?.parentElement, 'lte-clickrate lte-clickrate-dock'],
    ];
    for (const [box, cls] of targets) {
      if (!box) continue;
      let cr = box.querySelector(':scope > .lte-clickrate');
      if (!clicks) { cr?.remove(); continue; }
      if (!cr) { cr = document.createElement('span'); cr.className = cls; box.appendChild(cr); }
      setText(
        cr,
        `+ ${fmt(clicks)}/s clics`,
        `Clics automatiques : ${fmt(clicks)} bits/s, non comptés dans les bits/s du jeu\nTotal : ${fmt(prod + clicks)} bits/s`
      );
    }
  }

  /** Si les colonnes dépassent de l'écran, rétrécit les cartes du Labo juste assez pour les faire tenir. */
  function fitColumns(list, first) {
    const side = first?.row.querySelector(':scope > .lte-side');
    if (!side) return;
    const current = parseFloat(list.style.getPropertyValue('--lte-shrink')) || 0;
    const naturalRight = first.row.getBoundingClientRect().right + current; // bord droit sans rétrécissement
    const need = 12 + side.offsetWidth + 16; // écart + colonnes + marge
    // Saison 2 : le jeu défile dans #panelBody (sa barre de défilement mange ~15 px) → on mesure sa zone utile
    const avail = document.getElementById('panelBody')?.clientWidth || document.documentElement.clientWidth;
    const shrink = Math.max(0, Math.ceil(naturalRight + need - avail));
    if (Math.abs(shrink - current) >= 1) list.style.setProperty('--lte-shrink', `${shrink}px`);
  }

  /* ---- Prochaine amélioration de machine ----
   * Paliers vérifiés dans le jeu : 1, 5, 25, 50, 100, 150 machines. Au-delà ils varient : on lit les paliers
   * exacts dans les améliorations « Bientôt » (« 🔒 150 Raspberry Pi ») et on les retient (chrome.storage). */
  const BASE_TIERS = [1, 5, 25, 50, 100, 150];
  let learnedTiers = {}; // { "Raspberry Pi": [150, 300], … }
  function readTiers() {
    let changed = false;
    for (const el of document.querySelectorAll('#tycUpgrades .tyc-u.locked .tyc-uc')) {
      const m = el.textContent.replace(/^[^\d]*/, '').match(/^(\d+)\s+(.+?)\s*$/);
      if (!m || m[2].includes('+')) continue; // seulement « N Machine » (pas les combinaisons « A + B »)
      const n = Number(m[1]), name = m[2];
      const list = (learnedTiers[name] ||= []);
      if (!list.includes(n)) { list.push(n); list.sort((x, y) => x - y); changed = true; }
    }
    if (changed) chrome.storage.local.set({ tiers: learnedTiers });
    return learnedTiers;
  }
  /** Saison 2 : le jeu écrit lui-même « 25 / 50 → « Code en assembleur » ×2 » sous chaque machine.
   *  Renvoie le palier exact (50), ou null si le palier est déjà atteint (« disponible dans Améliorer »).
   *  undefined = le jeu n'affiche pas cette ligne (on retombe sur les paliers appris / habituels). */
  function domTier(row) {
    const t = row.querySelector('.tyc-tiert')?.textContent;
    if (!t) return undefined;
    const m = /(\d+)\s*\/\s*(\d+)/.exec(t);
    return m ? Number(m[2]) : null;
  }
  function nextTierTarget(row, name, count) {
    const dom = domTier(row);
    if (dom !== undefined) return dom === null || dom <= count ? NaN : dom;
    const learned = (learnedTiers[name] || []).filter((n) => n > count);
    const guessed = BASE_TIERS.filter((n) => n > count);
    return Math.min(...learned, ...guessed);
  }
  function updateNextTier(r, tiers, bits, rate) {
    const nameEl = r.row.querySelector('.tyc-bt b');
    if (!nameEl) return;
    let el = nameEl.querySelector(':scope > .lte-next');
    const learned = (tiers[r.name] || []).filter((n) => n > r.count);
    const target = nextTierTarget(r.row, r.name, r.count);
    if (!isFinite(target) || !isFinite(r.unit)) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('span');
      el.className = 'lte-next';
      nameEl.appendChild(el);
    }
    const n = target - r.count;
    const price = (r.unit * (GROWTH ** n - 1)) / (GROWTH - 1);
    // Couleur = temps pour pouvoir payer ces machines : vert = tout de suite … rouge = plus d'une heure
    const missing = isFinite(bits) ? Math.max(0, price - bits) : NaN;
    const wait = missing === 0 ? 0 : rate > 0 ? missing / rate : Infinity;
    const cls = !isFinite(wait) && isNaN(missing) ? 'lte-na'
      : wait === 0 ? 'lte-best' : wait < 60 ? 'lte-good' : wait < 600 ? 'lte-mid' : wait < 3600 ? 'lte-bad' : 'lte-awful';
    setTier(el, cls);
    setText(
      el,
      `(${n} restante${n > 1 ? 's' : ''} · ${fmt(price)})`,
      `Prochaine amélioration à ${target} ${r.name} : encore ${n} à acheter pour ${fmt(price)} bits\n` +
        (wait === 0 ? 'Payable tout de suite' : `Payable dans ${fmtDuration(wait)} au rythme actuel`) +
        (learned.includes(target) ? '' : '\n(palier habituel du jeu, non encore confirmé pour cette machine)')
    );
  }

  /** Échelle de bleu pour la hausse de prod : rel = hausse ÷ meilleure hausse (log, sur 4 ordres de grandeur). */
  function blueScale(rel) {
    const t = Math.max(0, Math.min(1, 1 + Math.log10(Math.max(rel, 1e-9)) / 4)); // 1 = la plus forte hausse
    const light = [150, 160, 220], dark = [30, 42, 150];
    const c = light.map((v, i) => Math.round(v + (dark[i] - v) * t));
    return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';

  /** Contour arrondi qui part du milieu en haut et tourne dans le sens horaire. */
  function ringPath(w, h, r) {
    const i = 1; // trait centré à 1 px du bord ; r = rayon du bouton − 1
    const L = i, T = i, R = w - i, B = h - i, cx = w / 2;
    return `M${cx},${T} H${R - r} A${r},${r} 0 0 1 ${R},${T + r} V${B - r} A${r},${r} 0 0 1 ${R - r},${B} ` +
      `H${L + r} A${r},${r} 0 0 1 ${L},${B - r} V${T + r} A${r},${r} 0 0 1 ${L + r},${T} Z`;
  }

  /** Contour de progression autour d'un bouton d'achat : cagnotte ÷ prix.
   *  p = progression 0…1 ; full = achat possible → contour masqué (style d'origine du site).
   *  intro = true : le contour repart de 0 et se remplit jusqu'à sa valeur (ouverture de l'onglet). */
  const INTRO_MS = 900;
  function updateRing(btn, p, full, intro = false) {
    if (!btn) return;
    let svg = btn.querySelector(':scope > svg.lte-ring');
    if (!svg) {
      svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'lte-ring');
      svg.setAttribute('aria-hidden', 'true');
      for (const cls of ['lte-ring-track', 'lte-ring-prog']) {
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('class', cls);
        path.setAttribute('pathLength', '100');
        svg.appendChild(path);
      }
      btn.appendChild(svg);
      btn.classList.add('lte-ring-on');
    }
    p = isFinite(p) ? Math.max(0, Math.min(1, p)) : 0;
    if (svg.classList.contains('lte-ring-hidden') !== full) svg.classList.toggle('lte-ring-hidden', full);
    if (full) return; // achat possible : on laisse le bouton tel que le site l'affiche

    // (Re)calcule le tracé si la taille du bouton a changé
    const w = btn.offsetWidth, h = btn.offsetHeight, size = `${w}x${h}`;
    if (svg.dataset.size !== size && w && h) {
      svg.dataset.size = size;
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      const radius = Math.max(0, (parseFloat(getComputedStyle(btn).borderTopLeftRadius) || 11) - 1);
      const d = ringPath(w, h, Math.min(radius, w / 2 - 1, h / 2 - 1));
      for (const path of svg.children) path.setAttribute('d', d);
    }
    const dash = `${(p * 100).toFixed(1)} 100`;
    const prog = svg.lastChild;
    if (intro) {
      // Animation d'ouverture : on part de 0, on force le rendu de ce point de départ, puis on vise la valeur
      svg.classList.add('lte-ring-intro');
      prog.setAttribute('stroke-dasharray', '0 100');
      getComputedStyle(prog).strokeDasharray; // applique « 0 » avant la transition
      clearTimeout(svg._lteIntro);
      svg._lteIntro = setTimeout(() => svg.classList.remove('lte-ring-intro'), INTRO_MS);
    }
    const prev = parseFloat(prog.getAttribute('stroke-dasharray'));
    if (!intro && isFinite(prev) && p * 100 < prev - 0.05) {
      // Le contour recule (unité suivante en mode Max, achat, prix qui monte) : il s'efface d'un coup,
      // sans animation à rebours. On coupe la transition, on applique, puis on la rétablit.
      svg.classList.add('lte-ring-snap');
      prog.setAttribute('stroke-dasharray', dash);
      getComputedStyle(prog).strokeDasharray;
      svg.classList.remove('lte-ring-snap');
      return;
    }
    if (prog.getAttribute('stroke-dasharray') !== dash) prog.setAttribute('stroke-dasharray', dash);
  }

  /** Remet les contours d'une zone à 0, sans animation (quand l'onglet se ferme), pour la prochaine ouverture. */
  function resetRings(container) {
    for (const prog of container.querySelectorAll('.lte-ring-prog')) prog.setAttribute('stroke-dasharray', '0 100');
  }

  /* ---- Cagnotte précise ----
   * Le compteur du jeu est arrondi (« 1 Md » = entre 1,0 et 1,1 Md). On estime la vraie valeur :
   * elle avance au rythme affiché (bits/s) et reste dans l'intervalle compatible avec l'affichage ;
   * à chaque changement du chiffre affiché, l'estimation se recale exactement sur la nouvelle borne. */
  /** Bits/s apportés par les clics automatiques : « +12,5 Md par clic · 🐒 3 clics/s auto » → 37,5 Md/s.
   *  Ils ne sont pas comptés dans les bits/s affichés par le jeu. */
  function autoClickRate() {
    const t = document.getElementById('tycClickVal')?.textContent || '';
    const per = parseNum((t.match(/([\d\s\u00a0\u202f.,]+\s*[A-Za-z]*)\s*par clic/) || [])[1]);
    const n = parseFloat(((t.match(/([\d.,]+)\s*clics?\/s/) || [])[1] || '').replace(',', '.'));
    return per > 0 && n > 0 ? per * n : 0;
  }
  /** Vitesse à laquelle la cagnotte monte : production (café compris) + clics auto. */
  function incomeRate() {
    return (parseNum(document.getElementById('tycRate')?.textContent) || 0) + autoClickRate();
  }

  const bitsTracker = { est: NaN, t: 0 };
  /** Pas du dernier chiffre affiché : "1 Md" → 0,1 Md ; "4,9 Md" → 0,1 Md ; "368 M" → 1 M ; "12 345" → 1 */
  function displayStep(text) {
    const m = String(text).replace(/[\s\u00a0\u202f]+(?=\d)/g, '').match(/(\d+)(?:[.,](\d+))?\s*([A-Za-z]*)/);
    if (!m || UNITS[m[3]] === undefined) return 0;
    const unit = UNITS[m[3]];
    if (m[2]) return unit * 10 ** -m[2].length;
    if (!m[3]) return 1;
    return (Number(m[1]) >= 100 ? 1 : 0.1) * unit;
  }
  function readBits() {
    const text = document.getElementById('tycBits')?.textContent;
    const low = parseNum(text);
    if (!isFinite(low)) return NaN;
    const step = displayStep(text), high = low + step;
    const rate = incomeRate();
    const now = performance.now(), T = bitsTracker;
    if (isFinite(T.est) && now - T.t < 5000) T.est += (rate * (now - T.t)) / 1000;
    else T.est = low;
    if (T.est < low) T.est = low;                       // le chiffre affiché vient de monter : recalage
    if (step > 0 && T.est >= high) T.est = high - step * 1e-3; // jamais au-delà de ce que l'affichage permet
    T.t = now;
    return T.est;
  }

  // Prix du bâtiment n°c = base × GROWTH^c (S.view.growth du jeu, mesuré à 1,15 via les prix ×1 / ×10).
  const GROWTH = 1.15;

  /** Mise à jour légère des seuls contours, onglets Labo et Améliorer (à chaque changement de la cagnotte).
   *  Quand un onglet devient visible, ses contours se remplissent depuis 0 (animation d'ouverture). */
  const shown = { tycBuildings: false, tycUpgrades: false };
  function updateRings() {
    if (!cfg.rings || document.hidden) return;
    const bits = readBits();
    const zone = (id, eachButton) => {
      const el = document.getElementById(id);
      const visible = !!(el && el.offsetParent);
      const intro = visible && !shown[id];
      if (!visible && shown[id] && el) resetRings(el);
      shown[id] = visible;
      if (visible) eachButton(el, intro);
    };
    // Labo : prix affiché dans le bouton (suit ×1 / ×10 / Max)
    zone('tycBuildings', (list, intro) => {
      for (const row of list.querySelectorAll('.tyc-b[data-b]')) {
        const btn = row.querySelector('.tyc-buy');
        const cost = parseNum(row.querySelector('.tyc-buyc')?.textContent);
        const label = row.querySelector('.tyc-buyl')?.textContent || '';
        const k = /^\s*Max/.test(label) ? Number((label.match(/\d+/) || [0])[0]) : 0;
        if (k >= 1 && isFinite(cost) && isFinite(bits)) {
          // Mode Max avec au moins 1 achetable : contour toujours affiché = progression vers le (k+1)e
          const next = (cost * (GROWTH - 1) * GROWTH ** k) / (GROWTH ** k - 1); // prix de l'unité suivante
          updateRing(btn, Math.min(0.999, (bits - cost) / next), false, intro);
        } else {
          const p = bits / cost;
          updateRing(btn, p, p >= 1 || !!btn?.classList.contains('ok'), intro);
        }
      }
    });
    // Améliorer : prix exact fourni par le jeu dans data-cost (améliorations disponibles uniquement)
    zone('tycUpgrades', (ups, intro) => {
      for (const tile of ups.querySelectorAll('.tyc-u[data-tyc-up][data-cost]')) {
        const p = bits / Number(tile.dataset.cost);
        updateRing(tile, p, p >= 1 || tile.classList.contains('ok'), intro);
      }
    });
  }

  /* ---- Décompte avant de pouvoir acheter (onglet Labo) ----
   * À gauche du bouton des machines pas encore achetables : (prix − cagnotte) ÷ production actuelle,
   * mis à jour à chaque tick. Réglage « eta » de la popup. */
  function fmtClock(sec) {
    const s = Math.ceil(sec);
    if (s < 60) return `${s} s`;
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    if (h >= 24) return fmtDuration(sec);
    const mm = String(m).padStart(2, '0'), rr = String(r).padStart(2, '0');
    return h ? `${h}:${mm}:${rr}` : `${m}:${rr}`;
  }
  function updateEtas() {
    if (!cfg.eta || document.hidden) return;
    const list = document.getElementById('tycBuildings');
    if (!list || !list.offsetParent) return;
    const bits = readBits();
    const rate = incomeRate();
    for (const row of list.querySelectorAll('.tyc-b[data-b]')) {
      const btn = row.querySelector('.tyc-buy');
      if (!btn) continue;
      btn.classList.add('lte-eta-on'); // réserve la place du ⏳ sur toutes les lignes (barres alignées)
      let el = btn.querySelector(':scope > .lte-eta');
      // Valeur native du jeu (« dans 2 min », plus précise) : reprise ici, masquée dans le bouton (CSS .lte-eta-on)
      const nativeEl = btn.querySelector('.tyc-buyt');
      const nativeTxt = (nativeEl?.textContent || '').replace(/\s+/g, ' ').trim();
      if (btn.classList.contains('ok') || (nativeEl && !nativeTxt)) { if (el) el.hidden = true; continue; }
      if (nativeTxt) {
        if (!el) { el = document.createElement('span'); el.className = 'lte-eta'; btn.appendChild(el); }
        el.hidden = false;
        setText(el, `⏳ ${nativeTxt.replace(/^dans\s+/i, '')}`, `Achetable ${nativeTxt.replace(/^dans/i, 'dans')} (calcul du jeu)`);
        continue;
      }
      // Repli (élément natif absent) : calcul de l'extension
      const cost = parseNum(row.querySelector('.tyc-buyc')?.textContent);
      const missing = cost - bits;
      if (!(missing > 0) || !(rate > 0)) { if (el) el.hidden = true; continue; }
      if (!el) {
        el = document.createElement('span');
        el.className = 'lte-eta';
        btn.appendChild(el);
      }
      el.hidden = false;
      const eta = missing / rate;
      setText(el, `⏳ ${fmtClock(eta)}`, `Achetable dans ${fmtDuration(eta)} au rythme actuel (${fmt(rate)} bits/s, clics auto compris)`);
    }
  }

  function setText(el, text, title) {
    if (el.textContent !== text) el.textContent = text;
    if (el.title !== title) el.title = title;
  }
  function setTier(el, cls) {
    if (!el.classList.contains(cls)) { el.classList.remove('lte-na', ...TIERS); el.classList.add(cls); }
  }

  // Le jeu (tick toutes les 125 ms) réécrit la cagnotte et la liste. On regroupe toutes les
  // mutations d'un même tick en une seule mise à jour (microtâche, avant le rendu) :
  //   - la liste a changé (achat, prix…) → mise à jour complète ;
  //   - seule la cagnotte a changé       → mise à jour légère des contours.
  let pendingFull = false, pendingRings = false, scheduled = false;
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (!el || el.closest('.lte-side, .lte-ring, .lte-head, .lte-next')) continue;
      if (el.id === 'tycBuildings' || el.closest('#tycBuildings')) pendingFull = true;
      else if (el.closest('#tycBits') || el.closest('#tycUpgrades')) pendingRings = true;
    }
    if (scheduled || !(pendingFull || pendingRings)) return;
    scheduled = true;
    queueMicrotask(() => {
      const full = pendingFull;
      scheduled = pendingFull = pendingRings = false;
      if (!running) return;
      observer.disconnect();
      try { if (full) update(); else { updateRings(); updateEtas(); updateBuy(); updateSablier(); } } finally { if (running) observe(); }
    });
  });
  const observe = () => observer.observe(document.body, { childList: true, subtree: true, characterData: true });

  /* ---- Achat rapide : bouton « → palier » dans la barre de quantité ----
   * « → palier » = acheter la machine cliquée jusqu'à son prochain palier d'amélioration.
   * DOM uniquement : on force le mode ×1 du jeu et on clique son bouton d'achat le bon
   * nombre de fois. Réglage « buy ». */
  let buyMode = null;  // null | 'tier'
  let buying = false;  // garde : ne pas intercepter nos propres clics programmés

  function tierRemaining(row, name, count) {
    const target = nextTierTarget(row, name, count);
    return isFinite(target) ? target - count : 0;
  }

  function injectBuyButtons() {
    const bar = document.getElementById('tycBuyN');
    if (!bar || bar.querySelector('.lte-buymode')) return;
    for (const [mode, label, title] of [
      ['tier', '→ palier', 'Acheter la machine cliquée jusqu’à son prochain palier d’amélioration'],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lte-buymode';
      b.dataset.lteBuy = mode;
      b.textContent = label;
      b.title = title;
      bar.appendChild(b);
    }
  }

  // Une seule fois par chargement de page : « Max » + « → palier » présélectionnés à l'ouverture du Labo.
  let defaultsApplied = false;
  function applyDefaultBuyMode() {
    const max = document.querySelector('#tycBuyN [data-tyc-n="max"]');
    if (defaultsApplied || !max || !document.querySelector('.lte-buymode')) return;
    defaultsApplied = true;
    buying = true; // garde : ce clic programmé ne doit pas désactiver notre mode
    try {
      if (!max.classList.contains('on')) max.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    } finally { buying = false; }
    buyMode = 'tier';
  }

  function updateBuy() {
    if (!cfg.buy) return;
    injectBuyButtons();
    applyDefaultBuyMode();
    for (const b of document.querySelectorAll('.lte-buymode')) {
      b.classList.toggle('on', b.dataset.lteBuy === buyMode);
    }
  }

  /** Nombre de machines à acheter pour atteindre le prochain palier de cette ligne (0 = rien à faire :
   *  palier déjà atteint — à acheter dans « Améliorer » —, tous les paliers faits, ou palier inconnu). */
  function rowTierRemaining(row) {
    const count = Number(row.querySelector('.tyc-cnt')?.textContent) || 0;
    const name = (row.querySelector('.tyc-bt b')?.firstChild?.textContent || '').trim();
    const n = tierRemaining(row, name, count);
    return n > 0 && n <= MAX_QUICK_BUY ? n : 0;
  }
  const MAX_QUICK_BUY = 300; // garde-fou : jamais plus de 300 clics programmés d'un coup

  // Achète n fois la machine via son vrai bouton, en forçant le mode ×1 du jeu puis en le restaurant.
  // try/finally : quoi qu'il arrive, on rend la main (garde `buying`) et on remet la quantité de l'utilisateur.
  function customBuy(row) {
    const n = row ? rowTierRemaining(row) : 0;
    if (!(n > 0) || buying) return;
    const id = row.dataset.b;
    buying = true;
    const prev = [...document.querySelectorAll('[data-tyc-n]')].find((b) => b.classList.contains('on'))?.dataset.tycN;
    const setMode = (v) => document.querySelector(`[data-tyc-n="${v}"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    try {
      if (prev !== '1') setMode('1');
      for (let i = 0; i < n; i++) {
        const b = document.querySelector(`#tycBuildings .tyc-b[data-b="${id}"] .tyc-buy`);
        if (!b) break;
        b.dispatchEvent(new MouseEvent('click', { bubbles: true })); // non abouti côté serveur si plus assez de bits
      }
    } finally {
      try { if (prev && prev !== '1') setMode(prev); } finally { buying = false; }
    }
  }

  // En mode d'achat rapide, un clic sur une machine lance customBuy au lieu de l'achat normal…
  // … sauf s'il n'y a rien à faire pour ce palier (déjà atteint, tous faits, inconnu) : le clic part alors
  // normalement vers le jeu, au lieu d'être avalé sans rien acheter.
  document.addEventListener('click', (e) => {
    if (buying || !buyMode) return;
    const btn = e.target.closest && e.target.closest('.tyc-buy');
    if (!btn || !btn.closest('#tycBuildings')) return;
    const row = btn.closest('.tyc-b[data-b]');
    if (!row || !rowTierRemaining(row)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    customBuy(row);
  }, true);

  // Clic sur nos boutons de mode ; choisir une quantité du jeu (×1/×10/Max) désactive notre mode.
  document.addEventListener('click', (e) => {
    const mine = e.target.closest && e.target.closest('.lte-buymode');
    if (mine) {
      e.preventDefault();
      e.stopPropagation();
      buyMode = buyMode === mine.dataset.lteBuy ? null : mine.dataset.lteBuy;
      updateBuy();
      return;
    }
    if (!buying && e.target.closest && e.target.closest('[data-tyc-n]') && buyMode) {
      buyMode = null;
      updateBuy();
    }
  }, true);

  /* ---- Sablier des améliorations disponibles ----
   * Onglet Améliorer : chaque carte « .tyc-u.ready » est une amélioration débloquée (data-cost =
   * coût en bits). On affiche le temps avant de pouvoir la payer = (coût − bits) ÷ rythme, comme
   * l'ETA des bâtiments. Les cartes « .ok » (déjà payables) et « .locked » (bloquées par un nombre
   * de machines, pas par le temps) n'en reçoivent pas. Réglage « sablier ». */
  function updateSablier() {
    if (!cfg.sablier || document.hidden) return;
    const bits = readBits();
    const rate = incomeRate();
    for (const card of document.querySelectorAll('.tyc-u.ready')) {
      let el = card.querySelector(':scope > .lte-sab');
      const cost = Number(card.dataset.cost);
      const missing = cost - bits;
      // Payable tout de suite (.ok), coût illisible, ou rythme nul → pas de sablier
      if (card.classList.contains('ok') || !card.offsetParent || !(missing > 0) || !(rate > 0)) {
        if (el) el.hidden = true;
        continue;
      }
      if (!el) {
        el = document.createElement('span');
        el.className = 'lte-sab';
        card.appendChild(el);
        card.classList.add('lte-sab-on');
      }
      el.hidden = false;
      const eta = missing / rate;
      setText(el, `⏳ ${fmtClock(eta)}`, `Payable dans ${fmtDuration(eta)} au rythme actuel (${fmt(rate)} bits/s, clics auto compris)`);
    }
  }

  /* ------------------------- Réglages (popup) ------------------------- */
  // chrome.storage.local : { indicators, rings, stats, eta, buy, sablier } (booléens, true par défaut).
  const DEFAULTS = { indicators: true, rings: true, stats: true, eta: true, buy: true, sablier: true, arrows: true };
  let cfg = { indicators: false, rings: false };
  let running = false, timer = null;

  const removeIndicators = () => {
    document.querySelectorAll('.lte-side, .lte-head, .lte-next').forEach((el) => el.remove());
    document.getElementById('tycBuildings')?.style.removeProperty('--lte-shrink');
    document.querySelectorAll('.lte-on').forEach((el) => el.classList.remove('lte-on'));
  };
  const removeEtas = () => {
    document.querySelectorAll('.lte-eta').forEach((el) => el.remove());
    document.querySelectorAll('.lte-eta-on').forEach((el) => el.classList.remove('lte-eta-on'));
  };
  const removeStats = () => {
    document.querySelectorAll('.lte-extra, .lte-clickrate').forEach((el) => el.remove());
    extrasAt = 0;
  };
  const removeRings = () => {
    shown.tycBuildings = shown.tycUpgrades = false; // la prochaine activation rejoue l'animation
    document.querySelectorAll('.lte-ring').forEach((el) => el.remove());
    document.querySelectorAll('.lte-ring-on').forEach((el) => el.classList.remove('lte-ring-on'));
  };
  const removeBuy = () => {
    buyMode = null;
    document.querySelectorAll('.lte-buymode').forEach((el) => el.remove());
  };
  const removeArrows = () => {
    document.querySelectorAll('.lte-arrows').forEach((el) => el.remove());
    document.querySelectorAll('.lte-arrows-on').forEach((el) => { el.classList.remove('lte-arrows-on'); el.style.removeProperty('--lte-gutter'); });
  };
  const removeSablier = () => {
    document.querySelectorAll('.lte-sab').forEach((el) => el.remove());
    document.querySelectorAll('.lte-sab-on').forEach((el) => el.classList.remove('lte-sab-on'));
  };

  /** Applique les réglages : retire ce qui est désactivé, démarre / arrête la surveillance de la page. */
  function applyConfig(next) {
    cfg = { ...cfg, ...next };
    if (!cfg.indicators) removeIndicators();
    if (!cfg.rings) removeRings();
    if (!cfg.stats) removeStats();
    if (!cfg.eta) removeEtas();
    if (!cfg.buy) removeBuy();
    if (!cfg.sablier) removeSablier();
    if (!cfg.arrows) removeArrows();
    const active = cfg.indicators || cfg.rings || cfg.stats || cfg.eta || cfg.buy || cfg.sablier || cfg.arrows;
    if (active && !running) {
      running = true;
      observe();
      timer = setInterval(update, 1000); // filet de sécurité
    } else if (!active && running) {
      running = false;
      observer.disconnect();
      clearInterval(timer);
    }
    if (running) update();
  }

  /* ---- Raccourci : 2 appuis rapides sur Ctrl = tout activer / tout désactiver ----
   * Ignoré si une autre touche est pressée entre les deux (Ctrl+C, Ctrl+clic…) ou si Ctrl est maintenu. */
  const DOUBLE_CTRL_MS = 400;
  let lastCtrlUp = -Infinity, ctrlClean = false;
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Control') { if (!e.repeat) ctrlClean = true; return; }
    ctrlClean = false; lastCtrlUp = -Infinity; // une autre touche : ce n'est pas un double Ctrl
  }, true);
  window.addEventListener('mousedown', () => { ctrlClean = false; lastCtrlUp = -Infinity; }, true);
  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Control' || !ctrlClean) return;
    ctrlClean = false;
    const now = performance.now();
    if (now - lastCtrlUp < DOUBLE_CTRL_MS) {
      lastCtrlUp = -Infinity;
      const allOn = Object.keys(DEFAULTS).every((k) => cfg[k]);
      chrome.storage.local.set(Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, !allOn]))); // applyConfig via onChanged
    } else {
      lastCtrlUp = now;
    }
  }, true);

  chrome.storage.local.get(null, (st) => {
    // Ancienne version : un seul interrupteur « enabled »
    if (typeof st.enabled === 'boolean' && st.indicators === undefined && st.rings === undefined) {
      st.indicators = st.rings = st.stats = st.eta = st.buy = st.enabled;
      chrome.storage.local.set({ indicators: st.enabled, rings: st.enabled, stats: st.enabled, eta: st.enabled, buy: st.enabled });
      chrome.storage.local.remove('enabled');
    }
    learnedTiers = st.tiers || {};
    applyConfig({ ...DEFAULTS, ...st });
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const next = {};
    for (const k of Object.keys(DEFAULTS)) if (changes[k]) next[k] = changes[k].newValue ?? DEFAULTS[k];
    if (Object.keys(next).length) applyConfig(next);
  });
})();

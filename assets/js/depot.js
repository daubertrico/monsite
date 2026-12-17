/* ==================================================================
   Dépôt express des photos et vidéos (La Voix Libre / S.O.U.L.)
   Page sans mot de passe, pensée pour s'ouvrir depuis un lien WhatsApp :
   prénom (mémorisé) → choisir photos et vidéos → envoyer.
   - Le concert est pris dans le lien (?c=<id d'événement Google Agenda>),
     sinon c'est le concert passé le plus récent de l'ensemble.
   - Photos : compressées puis envoyées au script Google (validation
     par Vincent avant la galerie).
   - Vidéos : envoi direct vers Drive, avec reprise automatique.
   ================================================================== */
(function () {
  'use strict';

  var ENSEMBLE = document.body.getAttribute('data-ensemble') || 'chorale';
  var PHOTOS_ENDPOINT = 'https://script.google.com/macros/s/AKfycbzQMQWjD6dL5fKaRPagrSE7tCquOCQpRTL9TSv7jhsQew34AZ4cXysEW32hHb167ZY-/exec';
  var CAL_API_KEY = 'AIzaSyDkjr4VKTHb1mzjUL_smPZslusM538Pbes';
  var CAL_IDS = {
    chorale: '8d33f051731fd272256bc497e3167c610e09fcab8e8a022315bdf7d1aa9a282e@group.calendar.google.com',
    soul:    '566b739a047c4ccbdfaef5b1c27f57bd9810a47c22294678e1ed5cb74fc2e5ce@group.calendar.google.com'
  };
  var JOURS_PARTICULIERS = /\b(pas de (chorale|répétition)|(chorale|répétition) maintenue?)\b/i;
  var EVENEMENT_PROBABLE = /concert|veill|no[eë]l|f[eê]te|d[ée]ambul|spectacle|sc[eè]ne|festival|caba/i;

  function $(id) { return document.getElementById(id); }

  // ---------- Concerts ----------
  var MOIS = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
  var MOIS_CHOR = ['jan.','fév.','mars','avr.','mai','juin','juil.','août','sep.','oct.','nov.','déc.'];
  var JOURS = ['dim.','lun.','mar.','mer.','jeu.','ven.','sam.'];
  // Même libellé que l'espace choristes (les galeries regroupent par ce libellé)
  function libelleConcert(summary, d) {
    return (summary || 'Concert') + ' – ' + JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS_CHOR[d.getMonth()] + ' ' + d.getFullYear();
  }
  function dateCourte(d) { return d.getDate() + ' ' + MOIS[d.getMonth()] + ' ' + d.getFullYear(); }

  async function chargerConcerts() {
    var timeMin = new Date(Date.now() - 365 * 24 * 3600 * 1000).toISOString();
    var timeMax = new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString();
    var url = 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(CAL_IDS[ENSEMBLE])
      + '/events?key=' + CAL_API_KEY
      + '&timeMin=' + encodeURIComponent(timeMin) + '&timeMax=' + encodeURIComponent(timeMax)
      + '&maxResults=250&orderBy=startTime&singleEvents=true';
    var data = await (await fetch(url)).json();
    var liste = [];
    (data.items || []).forEach(function (ev) {
      if (JOURS_PARTICULIERS.test(ev.summary || '')) return;
      var d = new Date(ev.start.dateTime || ev.start.date);
      liste.push({ id: ev.id, summary: ev.summary || 'Concert', date: d, label: libelleConcert(ev.summary, d) });
    });
    liste.sort(function (a, b) { return b.date - a.date; });
    return liste;
  }

  var concert = null;      // concert choisi
  var concerts = [];

  function afficherConcert() {
    if (!concert) { $('concert-nom').textContent = 'Choisissez le concert'; $('concert-date').textContent = ''; return; }
    $('concert-nom').textContent = concert.summary;
    $('concert-date').textContent = dateCourte(concert.date);
  }

  async function initConcert() {
    var demande = new URLSearchParams(location.search).get('c');
    try { concerts = await chargerConcerts(); } catch (e) { concerts = []; }
    var maintenant = Date.now() + 12 * 3600 * 1000;
    var passes = concerts.filter(function (c) { return c.date.getTime() <= maintenant; });
    if (demande) concert = concerts.find(function (c) { return c.id === demande; }) || null;
    if (!concert) concert = passes.find(function (c) { return EVENEMENT_PROBABLE.test(c.summary); }) || passes[0] || null;

    var sel = $('concert-select');
    sel.innerHTML = '';
    var proposes = passes.filter(function (c) { return EVENEMENT_PROBABLE.test(c.summary); });
    if (!proposes.length) proposes = passes;
    proposes.slice(0, 15).forEach(function (c) {
      var o = document.createElement('option');
      o.value = c.id; o.textContent = c.summary + ' · ' + dateCourte(c.date);
      if (concert && c.id === concert.id) o.selected = true;
      sel.appendChild(o);
    });
    if (concert && !proposes.slice(0, 15).find(function (c) { return c.id === concert.id; })) {
      var o2 = document.createElement('option');
      o2.value = concert.id; o2.textContent = concert.summary + ' · ' + dateCourte(concert.date); o2.selected = true;
      sel.insertBefore(o2, sel.firstChild);
    }
    sel.addEventListener('change', function () {
      concert = concerts.find(function (c) { return c.id === sel.value; }) || concert;
      afficherConcert();
      $('concert-choix').hidden = true;
    });
    afficherConcert();
    majBouton();
  }

  // ---------- Prénom ----------
  var CLE_NOM = 'depotNom';
  function initNom() {
    var nom = '';
    try {
      nom = localStorage.getItem(CLE_NOM) || '';
      if (!nom) {
        var p = JSON.parse(localStorage.getItem('choristeProfile') || '{}');
        nom = [p.prenom, p.nom].filter(Boolean).join(' ');
      }
    } catch (e) {}
    $('nom').value = nom;
    $('nom').addEventListener('input', function () {
      try { localStorage.setItem(CLE_NOM, $('nom').value.trim()); } catch (e) {}
      majBouton();
    });
  }

  // ---------- Fichiers ----------
  var fichiers = [];
  function estVideo(f) { return (f.type || '').indexOf('video/') === 0 || /\.(mov|mp4|m4v|3gp|webm|mkv)$/i.test(f.name || ''); }
  function fmtMo(n) {
    if (n < 1048576) return Math.max(1, Math.round(n / 1024)) + ' Ko';
    return (n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace('.', ',') + ' Mo';
  }
  function fmtDuree(sec) {
    if (!isFinite(sec) || sec < 0) return '';
    sec = Math.round(sec);
    if (sec < 60) return sec + ' s';
    var m = Math.floor(sec / 60), r = sec % 60;
    if (m < 60) return m + ' min' + (r ? ' ' + (r < 10 ? '0' : '') + r + ' s' : '');
    return Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
  }

  function afficherFichiers() {
    var g = $('apercus');
    g.innerHTML = '';
    var total = 0, nbP = 0, nbV = 0;
    fichiers.forEach(function (f, i) {
      total += f.size;
      var v = estVideo(f); if (v) nbV++; else nbP++;
      var case_ = document.createElement('div');
      case_.className = 'apercu';
      case_.id = 'apercu-' + i;
      var el = document.createElement(v ? 'video' : 'img');
      el.src = URL.createObjectURL(f);
      if (v) { el.muted = true; el.playsInline = true; el.preload = 'metadata'; }
      case_.appendChild(el);
      if (v) { var b = document.createElement('span'); b.className = 'badge'; b.textContent = '▶'; case_.appendChild(b); }
      var x = document.createElement('button');
      x.type = 'button'; x.className = 'retirer'; x.setAttribute('aria-label', 'Retirer'); x.textContent = '×';
      x.addEventListener('click', function () { fichiers.splice(i, 1); afficherFichiers(); });
      case_.appendChild(x);
      var etat = document.createElement('span'); etat.className = 'etat'; case_.appendChild(etat);
      g.appendChild(case_);
    });
    var parts = [];
    if (nbP) parts.push(nbP + ' photo' + (nbP > 1 ? 's' : ''));
    if (nbV) parts.push(nbV + ' vidéo' + (nbV > 1 ? 's' : ''));
    $('resume').textContent = parts.length ? parts.join(' et ') + ' · ' + fmtMo(total) : '';
    $('choisir-texte').textContent = fichiers.length ? 'Ajouter d\'autres photos ou vidéos' : 'Choisir mes photos et vidéos';
    majBouton();
  }

  function majBouton() {
    var b = $('envoyer');
    b.disabled = !(fichiers.length && concert && $('nom').value.trim());
    b.textContent = fichiers.length > 1 ? 'Envoyer les ' + fichiers.length + ' fichiers' : 'Envoyer';
    $('aide-nom').hidden = !!$('nom').value.trim() || !fichiers.length;
  }

  // ---------- Envoi au script Google ----------
  function xhrPost(body, onSent) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', PHOTOS_ENDPOINT);
      xhr.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded');
      // Pas d'écouteur de progression ici : il déclencherait une requête de
      // vérification (CORS) que le script Google refuse.
      xhr.onload = function () {
        try { var j = JSON.parse(xhr.responseText); if (j.error) reject(new Error(j.error)); else resolve(j); }
        catch (e) { reject(new Error('réponse illisible')); }
      };
      xhr.onerror = function () { reject(new Error('réseau')); };
      xhr.ontimeout = function () { reject(new Error('réseau')); };
      xhr.send(body);
    });
  }
  async function postGas(action, data, onSent, onRetry) {
    var p = new URLSearchParams();
    p.set('action', action);
    p.set('data', JSON.stringify(data));
    var body = p.toString(), err = null;
    for (var essai = 0; essai < 25; essai++) {
      try { return await xhrPost(body, onSent); }
      catch (e) {
        err = e;
        if (!/réseau|illisible/.test(e.message)) throw e;
        if (onRetry) onRetry(essai + 1);
        await attendreReseau(Math.min(20000, 2000 * (essai + 1)));
      }
    }
    throw err;
  }
  function attendreReseau(ms) {
    return new Promise(function (resolve) {
      if (navigator.onLine === false) {
        var f = function () { window.removeEventListener('online', f); setTimeout(resolve, 1500); };
        window.addEventListener('online', f);
      } else setTimeout(resolve, ms);
    });
  }

  // ---------- Photos ----------
  function compresser(file, maxW, q) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight;
        if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? resolve(b) : reject(new Error('photo illisible')); }, 'image/jpeg', q);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Format de photo non lu par ce navigateur')); };
      img.src = url;
    });
  }
  function enBase64(blob) {
    return new Promise(function (resolve) {
      var r = new FileReader();
      r.onloadend = function () { resolve(String(r.result).split(',')[1]); };
      r.readAsDataURL(blob);
    });
  }
  async function envoyerPhoto(file, meta, onProgress) {
    onProgress(0.05, 'Préparation…');
    var blob, mime = 'image/jpeg';
    try { blob = await compresser(file, 1600, 0.75); }
    catch (e) {
      if (file.size > 25 * 1024 * 1024) throw e;
      blob = file; mime = file.type || 'image/heic';   // envoyée telle quelle
    }
    var b64 = await enBase64(blob);
    onProgress(0.3, 'Envoi…');
    await postGas('upload_photo', Object.assign({}, meta, { base64: b64, mimeType: mime }), null, function () {
      onProgress(0.3, navigator.onLine === false ? 'Pas de réseau : reprise dès son retour…' : 'Connexion coupée, nouvel essai…');
    });
    onProgress(1, 'Envoyée');
  }

  // ---------- Vidéos : direct vers Drive, avec reprise ----------
  var MORCEAU = 8 * 1024 * 1024;
  function cleSession(file) { return 'envoiVideo:' + ENSEMBLE + ':' + file.name + ':' + file.size; }
  function lireSession(k) {
    try { var s = JSON.parse(localStorage.getItem(k) || 'null'); if (s && s.uploadUrl && Date.now() - s.t < 5 * 864e5) return s; } catch (e) {}
    return null;
  }
  function ecrireSession(k, s) { try { localStorage.setItem(k, JSON.stringify(s)); } catch (e) {} }
  function oublierSession(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function putMorceau(url, blob, start, total, onSent) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.setRequestHeader('Content-Range', 'bytes ' + start + '-' + (start + blob.size - 1) + '/' + total);
      if (xhr.upload) xhr.upload.onprogress = function (ev) { onSent(Math.min(ev.loaded, blob.size)); };
      xhr.onload = function () { resolve({ status: xhr.status, range: xhr.getResponseHeader('Range') || '', text: xhr.responseText || '' }); };
      xhr.onerror = xhr.ontimeout = xhr.onabort = function () { reject(new Error('réseau')); };
      xhr.send(blob);
    });
  }
  function expiree() { var e = new Error('La session d\'envoi a expiré : renvoyez cette vidéo.'); e.expiree = true; return e; }

  async function envoyerVideo(file, meta, onProgress) {
    if (file.size > 2 * 1024 * 1024 * 1024) throw new Error('Vidéo trop lourde (2 Go maximum)');
    var k = cleSession(file), s = lireSession(k), offset = 0, fileId = null;
    if (s) {
      onProgress(0, 0, 'Reprise de l\'envoi…');
      try {
        var st = await postGas('video_status', { uploadUrl: s.uploadUrl, total: file.size });
        if (st.expired) { s = null; oublierSession(k); }
        else if (st.done) { fileId = st.fileId; offset = file.size; }
        else offset = st.received || 0;
      } catch (e) { s = null; oublierSession(k); }
    }
    if (!s) {
      onProgress(0, 0, 'Préparation…');
      var d = await postGas('video_start_direct', Object.assign({}, meta, {
        mimeType: (file.type && file.type.indexOf('video/') === 0) ? file.type : 'video/mp4',
        size: file.size, origin: location.origin
      }));
      s = { uploadUrl: d.uploadUrl, filename: d.filename || meta.filename, t: Date.now() };
      ecrireSession(k, s);
    }
    var echecs = 0;
    while (!fileId && offset < file.size) {
      var fin = Math.min(offset + MORCEAU, file.size), base = offset;
      try {
        var r = await putMorceau(s.uploadUrl, file.slice(offset, fin), offset, file.size, function (n) {
          onProgress((base + n) / file.size, base + n, 'Envoi…');
        });
        if (r.status === 308) {
          var m = /bytes=0-(\d+)/.exec(r.range); offset = m ? Number(m[1]) + 1 : fin; echecs = 0;
        } else if (r.status === 200 || r.status === 201) {
          try { fileId = JSON.parse(r.text).id || null; } catch (e) {}
          offset = file.size;
          if (!fileId) fileId = (await postGas('video_status', { uploadUrl: s.uploadUrl, total: file.size })).fileId || null;
        } else if (r.status === 404 || r.status === 410) {
          oublierSession(k); throw expiree();
        } else throw new Error('Drive ' + r.status);
      } catch (e) {
        if (e.expiree) throw e;
        if (++echecs > 40) throw new Error('Connexion trop instable : renvoyez la même vidéo plus tard, l\'envoi reprendra où il s\'est arrêté.');
        var att = Math.min(30000, 2000 * echecs);
        onProgress(offset / file.size, offset, navigator.onLine === false
          ? 'Pas de réseau : reprise automatique dès son retour…'
          : 'Connexion coupée, reprise dans ' + Math.round(att / 1000) + ' s…');
        await attendreReseau(att);
        try {
          var st2 = await postGas('video_status', { uploadUrl: s.uploadUrl, total: file.size });
          if (st2.expired) { oublierSession(k); throw expiree(); }
          if (st2.done) { fileId = st2.fileId; offset = file.size; } else offset = st2.received || 0;
        } catch (e2) { if (e2.expiree) throw e2; }
      }
    }
    onProgress(1, file.size, 'Enregistrement…');
    await postGas('video_finish', Object.assign({}, meta, { fileId: fileId, filename: s.filename }));
    oublierSession(k);
  }

  // ---------- Écran allumé + avertissement ----------
  var verrou = null, enCours = false;
  async function ecranAllume(on) {
    try {
      if (on && 'wakeLock' in navigator && !verrou) { verrou = await navigator.wakeLock.request('screen'); verrou.addEventListener('release', function () { verrou = null; }); }
      else if (!on && verrou) { await verrou.release(); verrou = null; }
    } catch (e) {}
  }
  window.addEventListener('beforeunload', function (e) { if (enCours) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', function () { if (enCours && document.visibilityState === 'visible') ecranAllume(true); });

  // ---------- Envoi global (3 fichiers à la fois) ----------
  async function toutEnvoyer() {
    var nom = $('nom').value.trim();
    if (!nom || !concert || !fichiers.length) return;
    enCours = true; ecranAllume(true);
    $('formulaire').hidden = true;
    $('fin').hidden = true;
    $('progression').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });

    var liste = fichiers.slice();
    var n = liste.length;
    var poidsTotal = liste.reduce(function (a, f) { return a + f.size; }, 0);
    var parts = liste.map(function () { return 0; });
    var etapes = liste.map(function () { return ''; });
    var termines = 0, ok = 0, ratees = [];
    var t0 = Date.now();
    var concertSansSignes = concert.label.replace(/[^a-zA-Z0-9àâäéèêëïîôöùûüçœÀÂÄÉÈÊËÏÎÔÖÙÛÜÇŒ\s_-]/g, '');
    var base = Date.now();

    function rafraichir() {
      var fait = 0;
      liste.forEach(function (f, i) { fait += f.size * parts[i]; });
      var pct = poidsTotal ? Math.min(100, fait / poidsTotal * 100) : 0;
      $('barre').style.width = pct + '%';
      $('pourcent').textContent = Math.floor(pct) + ' %';
      var souci = etapes.find(function (e) { return /coup|réseau|Reprise/.test(e); });
      var txt = souci || (n > 1 ? termines + ' sur ' + n + ' envoyé' + (termines > 1 ? 's' : '') : (etapes[0] || 'Envoi…'));
      $('etape').textContent = txt;
      var ecoule = (Date.now() - t0) / 1000;
      var det = fmtMo(fait) + ' sur ' + fmtMo(poidsTotal);
      if (!souci && fait > 1048576 && ecoule > 4 && pct < 99) {
        var reste = (poidsTotal - fait) / (fait / ecoule);
        if (reste > 2) det += ' · environ ' + fmtDuree(reste) + ' restantes';
      }
      $('detail').textContent = det;
    }

    async function traiter(i) {
      var f = liste[i], v = estVideo(f);
      var ext = v ? ((f.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4') : 'jpg';
      var meta = {
        filename: concertSansSignes + '_' + (base + i) + '_' + (i + 1) + '.' + ext,
        concert: concert.label, eventId: concert.id, ensemble: ENSEMBLE,
        uploaderName: nom, description: 'Dépôt express'
      };
      try {
        if (v) await envoyerVideo(f, meta, function (part, octets, etape) { parts[i] = part; etapes[i] = etape || ''; rafraichir(); });
        else await envoyerPhoto(f, meta, function (part, etape) { parts[i] = part; etapes[i] = etape || ''; rafraichir(); });
        ok++;
      } catch (err) {
        ratees.push({ f: f, msg: err.message || 'erreur' });
      }
      parts[i] = 1; etapes[i] = ''; termines++;
      rafraichir();
    }

    var prochain = 0;
    async function ouvrier() {
      while (prochain < n) { var i = prochain++; await traiter(i); }
    }
    rafraichir();
    await Promise.all([ouvrier(), ouvrier(), ouvrier()]);

    enCours = false; ecranAllume(false);
    // Prévient Vincent par mail (sans bloquer la personne si ça échoue)
    if (ok) {
      try {
        var pn = new URLSearchParams();
        pn.set('action', 'depot_notif');
        pn.set('data', JSON.stringify({ uploaderName: nom, concert: concert.label, ensemble: ENSEMBLE }));
        xhrPost(pn.toString()).catch(function () {});
      } catch (e) {}
    }
    $('progression').hidden = true;
    $('fin').hidden = false;
    if (!ratees.length) {
      $('fin-titre').textContent = 'Merci ' + nom.split(' ')[0] + ' !';
      $('fin-texte').textContent = ok > 1 ? 'Vos ' + ok + ' fichiers sont bien arrivés.' : 'Votre fichier est bien arrivé.';
      fichiers = [];
    } else {
      $('fin-titre').textContent = ok ? ok + ' envoyé' + (ok > 1 ? 's' : '') + ', ' + ratees.length + ' en échec' : 'L\'envoi n\'a pas abouti';
      $('fin-texte').textContent = 'Raison : ' + ratees[0].msg + '. Touchez « Réessayer » : les vidéos reprendront là où elles s\'étaient arrêtées.';
      fichiers = ratees.map(function (r) { return r.f; });
    }
    $('reessayer').hidden = !ratees.length;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- Démarrage ----------
  document.addEventListener('DOMContentLoaded', function () {
    initNom();
    initConcert();
    $('fichiers').addEventListener('change', function () {
      ajouter(this.files);
      this.value = '';
    });
    function ajouter(liste) {
      Array.prototype.forEach.call(liste, function (f) {
        if (!/^(image|video)\//.test(f.type || '') && !/\.(jpe?g|png|heic|heif|webp|mov|mp4|m4v|3gp|webm|mkv)$/i.test(f.name || '')) return;
        if (!fichiers.find(function (x) { return x.name === f.name && x.size === f.size; })) fichiers.push(f);
      });
      afficherFichiers();
    }
    var zone = document.querySelector('.choisir');
    ['dragenter', 'dragover'].forEach(function (t) {
      document.addEventListener(t, function (e) { e.preventDefault(); zone.classList.add('survol'); });
    });
    ['dragleave', 'drop'].forEach(function (t) {
      document.addEventListener(t, function (e) { e.preventDefault(); if (t === 'drop' || !e.relatedTarget) zone.classList.remove('survol'); });
    });
    document.addEventListener('drop', function (e) {
      if (enCours || !e.dataTransfer) return;
      ajouter(e.dataTransfer.files);
    });
    $('changer-concert').addEventListener('click', function () { $('concert-choix').hidden = !$('concert-choix').hidden; });
    $('envoyer').addEventListener('click', toutEnvoyer);
    $('encore').addEventListener('click', function () {
      $('fin').hidden = true; $('formulaire').hidden = false; afficherFichiers();
    });
    $('reessayer').addEventListener('click', function () {
      $('fin').hidden = true; $('formulaire').hidden = false; afficherFichiers(); toutEnvoyer();
    });
  });
})();

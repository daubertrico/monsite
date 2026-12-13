// ============================================================
// La Voix Libre — « Je ne reçois pas les mails »
// Script Google Apps Script lié au fichier maître
// « Effectif par pupitre version 15-09 » (Drive La Voix Libre,
// BUREAU LVL DOSSIER MAITRE > 04 - Adhérents).
//
// Reçoit le formulaire de l'espace choristes du site, ajoute la
// personne dans l'onglet « Inscrit·es via le site ». La liste
// générale de la page de garde (Résumé, colonne G) reprend cet
// onglet à la suite de la liste des pupitres.
//
// Déploiement : Extensions > Apps Script depuis le fichier maître,
// coller ce code, Déployer > Nouveau déploiement > Application Web,
// « Exécuter en tant que : moi », « Accès : tout le monde ».
// ============================================================

var ONGLET = 'Inscrit·es via le site';
var ENTETES = ['Nom', 'Prénom', 'Téléphone', 'Email', 'Pupitre', 'Ancienne adresse', 'Date'];
var ONGLETS_PUPITRES = ['Sopranes', 'alti', 'Hommes'];
var MAIL_BUREAU = 'lavoixlibrerennes@gmail.com';

function doGet() {
  return _json({ ok: true, service: 'mails-choristes' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var p = (e && e.parameter) || {};

    // Piège à robots : champ caché qui doit rester vide
    if (p.site_web) return _json({ ok: true });

    var prenom = _propre(p.prenom, 60);
    var nom = _propre(p.nom, 60);
    var pupitre = _propre(p.pupitre, 30);
    var email = _propre(p.email, 120).toLowerCase();
    var ancien = _propre(p.ancien_email, 120).toLowerCase();
    var tel = _propre(p.telephone, 30);

    if (!prenom || !nom || !email) return _json({ ok: false, error: 'champs_manquants' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return _json({ ok: false, error: 'email_invalide' });

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var feuille = _onglet(ss);

    // Déjà présent·e ? (onglet du site + onglets des pupitres, colonne Email)
    if (_dejaPresent(ss, feuille, email)) {
      return _json({ ok: true, deja: true });
    }

    feuille.appendRow([nom, prenom, tel ? "'" + tel : '', email, pupitre, ancien,
      Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm')]);

    _prevenir(prenom, nom, pupitre, email, ancien);
    return _json({ ok: true });
  } catch (err) {
    return _json({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function _onglet(ss) {
  var f = ss.getSheetByName(ONGLET);
  if (!f) {
    f = ss.insertSheet(ONGLET);
    f.getRange(1, 1, 1, ENTETES.length).setValues([ENTETES]).setFontWeight('bold');
    f.setFrozenRows(1);
  }
  return f;
}

function _dejaPresent(ss, feuilleSite, email) {
  var listes = [feuilleSite];
  ONGLETS_PUPITRES.forEach(function (n) { var f = ss.getSheetByName(n); if (f) listes.push(f); });
  for (var i = 0; i < listes.length; i++) {
    var f = listes[i];
    var der = f.getLastRow();
    if (der < 1) continue;
    var valeurs = f.getRange(1, 4, der, 1).getValues(); // colonne D = Email partout
    for (var j = 0; j < valeurs.length; j++) {
      if (String(valeurs[j][0]).trim().toLowerCase() === email) return true;
    }
  }
  return false;
}

function _prevenir(prenom, nom, pupitre, email, ancien) {
  // 1. Confirmation à la personne : prouve que la nouvelle adresse fonctionne
  try {
    MailApp.sendEmail({
      to: email,
      name: 'La Voix Libre',
      replyTo: MAIL_BUREAU,
      subject: 'La Voix Libre : votre adresse est bien enregistrée',
      htmlBody:
        '<p>Bonjour ' + _html(prenom) + ',</p>' +
        '<p>Votre adresse mail a bien été ajoutée à la liste des choristes de La Voix Libre. ' +
        'Vous recevrez désormais les mails de la chorale à cette adresse.</p>' +
        '<p>Pensez à vérifier de temps en temps votre dossier « Spam » ou « Promotions » : ' +
        'si un de nos mails s\'y trouve, marquez-le comme « non spam » pour que les suivants arrivent bien.</p>' +
        '<p>À lundi !<br>La Voix Libre<br>' +
        '<a href="https://chanterlavoixlibre.fr">chanterlavoixlibre.fr</a> · ' +
        '<a href="https://www.instagram.com/chanterlavoixlibre/">Instagram @chanterlavoixlibre</a></p>'
    });
  } catch (x) {}
  // 2. Info au bureau
  try {
    MailApp.sendEmail({
      to: MAIL_BUREAU,
      subject: 'Espace choristes : nouvelle adresse ajoutée (' + prenom + ' ' + nom + ')',
      body: prenom + ' ' + nom + (pupitre ? ' (' + pupitre + ')' : '') +
        '\nNouvelle adresse : ' + email +
        (ancien ? '\nAncienne adresse indiquée : ' + ancien : '') +
        '\n\nAjouté·e dans l\'onglet « ' + ONGLET + ' » du fichier maître, donc dans la liste générale de la page de garde.'
    });
  } catch (x) {}
}

function _propre(v, max) {
  var s = String(v || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
  return s.replace(/^[=+\-@]+/, ''); // pas de formule injectée dans la feuille
}
function _html(s) {
  return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
}
function _json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

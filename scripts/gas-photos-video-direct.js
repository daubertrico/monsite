// Ajout au projet Apps Script « Photos la voix libre » (compte lavoixlibrerennes), déployé le 17/12/2026 (version 18).
// Routes ajoutées dans doPost : video_start_direct, video_status, video_finish.


// ================================================================
// Envoi DIRECT des vidéos (navigateur → Drive), ajouté le 17/12/2026
// Le script ouvre la session d'envoi Drive au nom du site (Origin),
// puis le navigateur envoie les morceaux directement à Drive :
// beaucoup plus rapide que le relais par le script, avec reprise.
// ================================================================
const VIDEO_ORIGINES_AUTORISEES = [
  'https://chanterlavoixlibre.fr',
  'https://www.chanterlavoixlibre.fr',
  'https://daubertrico.github.io'
];
const DIRECT_UPLOAD_PREFIX = 'https://www.googleapis.com/upload/drive/';

function videoStartDirect(data) {
  const origine = VIDEO_ORIGINES_AUTORISEES.indexOf(data.origin) >= 0 ? data.origin : VIDEO_ORIGINES_AUTORISEES[0];
  const taille = Number(data.size) || 0;
  if (!taille || taille > 2 * 1024 * 1024 * 1024) return jsonOk({ error: 'Taille de vidéo invalide (2 Go maximum)' });
  const mime = (data.mimeType && String(data.mimeType).indexOf('video/') === 0) ? data.mimeType : 'video/mp4';
  const nom = String(data.filename || ('video_' + Date.now() + '.mp4')).slice(0, 200);
  const dossier = getVideoFolder();
  const meta = {
    name: nom,
    mimeType: mime,
    parents: [dossier.getId()],
    description: [data.concert, data.uploaderName, data.ensemble, data.description].filter(String).join(' · ')
  };
  const res = UrlFetchApp.fetch(DIRECT_UPLOAD_PREFIX + 'v3/files' + '?' + 'uploadType=resumable&supportsAllDrives=true', {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    payload: JSON.stringify(meta),
    headers: {
      Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
      'X-Upload-Content-Type': mime,
      'X-Upload-Content-Length': String(taille),
      Origin: origine
    },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) {
    return jsonOk({ error: 'Drive a refusé l\'ouverture de l\'envoi (' + res.getResponseCode() + ')' });
  }
  const h = res.getHeaders();
  const url = h['Location'] || h['location'];
  if (!url) return jsonOk({ error: 'Drive n\'a pas donné d\'adresse d\'envoi' });
  return jsonOk({ success: true, uploadUrl: url, filename: nom });
}

// Où en est un envoi ? (pour reprendre après une coupure)
function videoStatus(data) {
  const url = String(data.uploadUrl || '');
  if (url.indexOf(DIRECT_UPLOAD_PREFIX) !== 0) return jsonOk({ error: 'Adresse d\'envoi invalide' });
  const total = Number(data.total) || 0;
  const res = UrlFetchApp.fetch(url, {
    method: 'put',
    headers: { 'Content-Range': 'bytes */' + total },
    payload: '',
    muteHttpExceptions: true,
    followRedirects: false
  });
  const code = res.getResponseCode();
  if (code === 200 || code === 201) {
    let id = '';
    try { id = JSON.parse(res.getContentText()).id || ''; } catch (e) {}
    return jsonOk({ success: true, done: true, fileId: id, received: total });
  }
  if (code === 308) {
    const h = res.getHeaders();
    const range = h['Range'] || h['range'] || '';
    const m = /bytes=0-(\d+)/.exec(range);
    return jsonOk({ success: true, done: false, received: m ? Number(m[1]) + 1 : 0 });
  }
  if (code === 404 || code === 410) return jsonOk({ success: true, expired: true });
  return jsonOk({ error: 'Statut Drive inattendu (' + code + ')' });
}

// Fin d'envoi : vérifie le fichier et l'inscrit dans l'onglet Vidéos
function videoFinish(data) {
  const id = String(data.fileId || '');
  if (!id) return jsonOk({ error: 'Identifiant de fichier manquant' });
  let fichier;
  try { fichier = DriveApp.getFileById(id); } catch (e) { return jsonOk({ error: 'Fichier introuvable' }); }
  const dossierId = getVideoFolder().getId();
  let dansDossier = false;
  const parents = fichier.getParents();
  while (parents.hasNext()) { if (parents.next().getId() === dossierId) dansDossier = true; }
  if (!dansDossier) return jsonOk({ error: 'Fichier hors du dossier Vidéos' });

  const sheet = getVideoSheet();
  const ids = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues() : [];
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === id) return jsonOk({ success: true, fileId: id, already: true });
  }
  sheet.appendRow([
    id,
    fichier.getName(),
    data.concert || '',
    data.uploaderName || '',
    new Date().toISOString(),
    data.description || '',
    data.eventId || '',
    data.ensemble || '',
    Math.round(fichier.getSize() / 1048576),
    'pending'
  ]);
  return jsonOk({ success: true, fileId: id });
}

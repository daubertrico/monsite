// === Bouton "Synchroniser le matériel chansons maintenant" ===
// Petit relais entre l'espace choristes (site statique GitHub Pages) et
// l'API GitHub : il lance le workflow "Sync materiel chansons (Drive)" sans
// exposer de jeton GitHub dans le code public du site.
//
// Mise en place (une seule fois) :
// 1. Créer un projet sur https://script.google.com (projet autonome), coller
//    ce fichier dans Code.gs.
// 2. Paramètres du projet > Propriétés du script, ajouter :
//      GITHUB_TOKEN = jeton GitHub "fine-grained" limité au dépôt
//                     daubertrico/monsite, permission "Actions : Read and write"
//      SYNC_KEY     = un mot de passe de ton choix (demandé une fois par le
//                     bouton, puis mémorisé dans ton navigateur)
// 3. Déployer > Nouveau déploiement > Application Web :
//    Exécuter en tant que Moi, Accès : Tout le monde.
// 4. Copier l'URL /exec dans MATERIEL_SYNC_ENDPOINT (espace-choristes.html).

var REPO = 'daubertrico/monsite';
var SYNC_WORKFLOW = 'sync-drive-materiel.yml';
var DEPLOY_WORKFLOW = 'minify-and-deploy.yml';

function doPost(e) {
  try {
    if (!_checkKey(e.parameter.key)) return _json({ error: 'bad_key' });
    var action = (e.parameter.action || '').toLowerCase();
    if (action === 'sync') return _dispatchSync();
    return _json({ error: 'unknown_action' });
  } catch (err) {
    return _json({ error: err.toString() });
  }
}

function doGet(e) {
  try {
    if (!_checkKey(e.parameter.key)) return _json({ error: 'bad_key' });
    var action = (e.parameter.action || '').toLowerCase();
    if (action === 'status') {
      return _json({ ok: true, sync: _lastRun(SYNC_WORKFLOW), deploy: _lastRun(DEPLOY_WORKFLOW) });
    }
    return _json({ error: 'unknown_action' });
  } catch (err) {
    return _json({ error: err.toString() });
  }
}

function _checkKey(key) {
  var expected = PropertiesService.getScriptProperties().getProperty('SYNC_KEY');
  return !!expected && key === expected;
}

function _github(method, path, payload) {
  var token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('GITHUB_TOKEN manquant dans les propriétés du script.');
  var options = {
    method: method,
    muteHttpExceptions: true,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    }
  };
  if (payload) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(payload);
  }
  var res = UrlFetchApp.fetch('https://api.github.com/repos/' + REPO + path, options);
  var text = res.getContentText();
  return { code: res.getResponseCode(), body: text ? JSON.parse(text) : null };
}

function _dispatchSync() {
  var res = _github('post', '/actions/workflows/' + SYNC_WORKFLOW + '/dispatches', { ref: 'main' });
  if (res.code !== 204) {
    return _json({ error: 'github_' + res.code, detail: res.body && res.body.message });
  }
  return _json({ ok: true, requestedAt: new Date().toISOString() });
}

function _lastRun(workflow) {
  var res = _github('get', '/actions/workflows/' + workflow + '/runs?per_page=1');
  var run = res.body && res.body.workflow_runs && res.body.workflow_runs[0];
  if (!run) return null;
  return {
    status: run.status,          // queued | in_progress | completed
    conclusion: run.conclusion,  // success | failure | cancelled | null
    event: run.event,
    createdAt: run.created_at,
    updatedAt: run.updated_at,
    url: run.html_url
  };
}

function _json(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

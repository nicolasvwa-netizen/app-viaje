/**
 * Conector privado entre la planilla y la app de la luna de miel.
 * Se pega en la planilla: Extensiones > Apps Script.
 * Entrega la planilla y los archivos de SU carpeta de Drive solo a quien tenga la clave.
 */

/** Ejecutar UNA vez desde el editor: pide permisos y muestra la clave privada. */
function configurar() {
  var props = PropertiesService.getScriptProperties();
  var clave = props.getProperty('CLAVE');
  if (!clave) {
    clave = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('CLAVE', clave);
  }
  exportarPlanilla_();
  listarArchivos_();
  Logger.log('Tu clave privada es: ' + clave);
}

/** Si la clave se filtra: ejecutar esta función y escribir la nueva en los teléfonos. */
function cambiarClave() {
  PropertiesService.getScriptProperties().deleteProperty('CLAVE');
  configurar();
}

function doPost(e) {
  try {
    var p = JSON.parse(e.postData.contents);
    var clave = PropertiesService.getScriptProperties().getProperty('CLAVE');
    if (!clave || p.clave !== clave) return responder_({ error: 'Clave incorrecta.' });

    if (p.accion === 'indice') {
      return responder_({ planilla: Utilities.base64Encode(exportarPlanilla_().getBytes()), archivos: listarArchivos_() });
    }
    if (p.accion === 'archivo') {
      // Solo se entregan archivos que estén en la lista
      var permitido = listarArchivos_().some(function (a) { return a.id === p.id; });
      if (!permitido) return responder_({ error: 'Archivo no disponible.' });
      var blob = DriveApp.getFileById(p.id).getBlob();
      return responder_({ tipo: blob.getContentType(), datos: Utilities.base64Encode(blob.getBytes()) });
    }
    return responder_({ error: 'Acción desconocida.' });
  } catch (err) {
    return responder_({ error: 'Error del conector: ' + err.message });
  }
}

function responder_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function exportarPlanilla_() {
  SpreadsheetApp.flush();
  var id = SpreadsheetApp.getActiveSpreadsheet().getId();
  return UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + id + '/export?format=xlsx', {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }
  }).getBlob();
}

/** Archivos de la carpeta donde está la planilla (y sus subcarpetas). */
function listarArchivos_() {
  var idPlanilla = SpreadsheetApp.getActiveSpreadsheet().getId();
  var padres = DriveApp.getFileById(idPlanilla).getParents();
  if (!padres.hasNext()) return [];
  var raiz = padres.next();
  // Seguridad: nunca publicar todo "Mi unidad"
  if (raiz.getId() === DriveApp.getRootFolder().getId()) {
    throw new Error('Pon la planilla dentro de una carpeta del viaje, no suelta en Mi unidad.');
  }
  var lista = [];
  recorrer_(raiz, 'Pasajes y reservas', idPlanilla, lista, 0);
  return lista;
}

function recorrer_(carpeta, nombre, idPlanilla, lista, nivel) {
  var archivos = carpeta.getFiles();
  while (archivos.hasNext()) {
    var f = archivos.next();
    var tipo = f.getMimeType();
    var esPermitido = tipo === 'application/pdf' || tipo.indexOf('image/') === 0 || tipo === 'application/vnd.google-apps.document';
    if (f.getId() === idPlanilla || !esPermitido || f.getSize() > 20 * 1024 * 1024) continue;
    lista.push({ id: f.getId(), nombre: f.getName(), carpeta: nombre, modificado: f.getLastUpdated().getTime() });
  }
  if (nivel >= 2) return;
  var sub = carpeta.getFolders();
  while (sub.hasNext()) {
    var s = sub.next();
    recorrer_(s, s.getName(), idPlanilla, lista, nivel + 1);
  }
}

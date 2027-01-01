/* Lee el .xlsx exportado desde Google Sheets (celdas, enlaces e imágenes). */
'use strict';

const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

async function leerXlsx(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const xml = async p => {
    const f = zip.file(p);
    return f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null;
  };
  const tags = (node, name) => node ? Array.from(node.getElementsByTagNameNS('*', name)) : [];
  const rid = el => el.getAttribute('r:id') || el.getAttribute('r:embed');
  const resolve = (base, target) => {
    if (target.startsWith('/')) return target.slice(1);
    const parts = base.split('/').slice(0, -1);
    for (const p of target.split('/')) p === '..' ? parts.pop() : parts.push(p);
    return parts.join('/');
  };
  const rels = async path => {
    const i = path.lastIndexOf('/');
    const doc = await xml(`${path.slice(0, i)}/_rels/${path.slice(i + 1)}.rels`);
    const out = {};
    for (const r of tags(doc, 'Relationship')) {
      const t = r.getAttribute('Target');
      out[r.getAttribute('Id')] = r.getAttribute('TargetMode') === 'External' ? t : resolve(path, t);
    }
    return out;
  };

  const shared = tags(await xml('xl/sharedStrings.xml'), 'si')
    .map(si => tags(si, 't').map(t => t.textContent).join(''));
  const styles = await xml('xl/styles.xml');
  const fmts = {};
  for (const n of tags(styles, 'numFmt')) fmts[n.getAttribute('numFmtId')] = n.getAttribute('formatCode');
  const xfs = tags(tags(styles, 'cellXfs')[0], 'xf').map(x => {
    const id = x.getAttribute('numFmtId');
    return fmts[id] || (+id >= 18 && +id <= 21 ? 'h:mm' : +id >= 14 && +id <= 22 ? 'd/m/yyyy' : '');
  });

  const formatear = (n, fmt) => {
    const limpio = fmt.replace(/"[^"]*"/g, '').toLowerCase();
    if (limpio.includes('h') && limpio.includes(':') && !/[dy]/.test(limpio)) {
      const min = Math.round((n % 1) * 1440);
      return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
    }
    if (/[dy]/.test(limpio) && !fmt.includes('$')) {
      const d = new Date(Math.round((n - 25569) * 86400000));
      const dia = d.getUTCDate(), mes = d.getUTCMonth(), y = d.getUTCFullYear();
      if (fmt.includes('/')) return `${dia}/${mes + 1}/${y}`;
      return `${dia} de ${MESES[mes]}` + (limpio.includes('y') ? ` de ${y}` : '');
    }
    if (fmt.includes('$')) return '$' + Math.round(n).toLocaleString('de-DE');
    return String(Math.round(n * 100) / 100);
  };

  const wbRels = await rels('xl/workbook.xml');
  const hojas = [];
  for (const s of tags(await xml('xl/workbook.xml'), 'sheet')) {
    if (s.getAttribute('state') === 'hidden') continue;
    const path = wbRels[rid(s)];
    const doc = await xml(path);
    const r = await rels(path);
    const celdas = [];
    for (const c of tags(doc, 'c')) {
      const v = tags(c, 'v')[0]?.textContent;
      const t = c.getAttribute('t');
      let texto;
      if (t === 's') texto = shared[+v];
      else if (t === 'inlineStr') texto = tags(c, 't').map(x => x.textContent).join('');
      else if (t === 'str' || t === 'e') texto = t === 'e' ? '' : v;
      else if (v !== undefined) texto = formatear(+v, xfs[+c.getAttribute('s') || 0] || '');
      texto = (texto ?? '').trim();
      if (!texto) continue;
      const m = c.getAttribute('r').match(/^([A-Z]+)(\d+)$/);
      const col = [...m[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      celdas.push({ ref: m[0], col, fila: +m[2] - 1, texto });
    }
    for (const h of tags(doc, 'hyperlink')) {
      const celda = celdas.find(c => c.ref === h.getAttribute('ref').split(':')[0]);
      if (celda && r[rid(h)]) celda.link = r[rid(h)];
    }
    const imagenes = [];
    const dib = tags(doc, 'drawing')[0];
    if (dib) {
      const dpath = r[rid(dib)];
      const ddoc = await xml(dpath);
      const drels = await rels(dpath);
      for (const a of [...tags(ddoc, 'oneCellAnchor'), ...tags(ddoc, 'twoCellAnchor')]) {
        const blip = tags(a, 'blip')[0];
        const from = tags(a, 'from')[0];
        if (!blip || !from) continue;
        const media = drels[rid(blip)];
        const f = zip.file(media);
        if (!f) continue;
        const ext = media.split('.').pop().toLowerCase();
        const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`;
        imagenes.push({
          col: +tags(from, 'col')[0].textContent,
          fila: +tags(from, 'row')[0].textContent,
          blob: new Blob([await f.async('arraybuffer')], { type: mime })
        });
      }
      imagenes.sort((a, b) => a.col - b.col || a.fila - b.fila);
    }
    hojas.push({ nombre: s.getAttribute('name'), celdas, imagenes });
  }
  return hojas;
}

/* Convierte las hojas en la información del viaje. Se guía por los títulos, no por posiciones fijas. */
function armarViaje(hojas, anio) {
  const porNombre = n => hojas.find(h => norm(h.nombre).startsWith(n));
  const viaje = { documentos: [], personas: [], datos: [], tramos: [], total: '', extras: [], imagenesDocs: [] };
  const filas = h => {
    const out = [];
    for (const c of h.celdas) (out[c.fila] ||= {})[c.col] = c;
    return out;
  };

  const hDocs = porNombre('documentos');
  if (hDocs) {
    const f = filas(hDocs);
    const tabla = hDocs.celdas.find(c => norm(c.texto) === 'documento');
    if (tabla) {
      const cab = f[tabla.fila];
      const col = n => +Object.keys(cab).find(k => norm(cab[k].texto).startsWith(n));
      const [q, v, e, a] = [col('quien'), col('fecha'), col('estado'), col('accion')];
      for (let i = tabla.fila + 1; f[i]?.[tabla.col]; i++) {
        viaje.documentos.push({ quien: f[i][q]?.texto || '', nombre: f[i][tabla.col].texto, vence: f[i][v]?.texto || '', estado: f[i][e]?.texto || '', accion: f[i][a]?.texto || '' });
      }
    }
    const datos = hDocs.celdas.find(c => norm(c.texto) === 'datos');
    if (datos) {
      const cab = f[datos.fila];
      const cols = Object.keys(cab).map(Number).filter(k => k > datos.col).sort((a, b) => a - b);
      viaje.personas = cols.map(k => cab[k].texto);
      for (let i = datos.fila + 1; f[i]?.[datos.col]; i++) {
        viaje.datos.push({ campo: f[i][datos.col].texto, valores: cols.map(k => f[i][k]?.texto || '') });
      }
    }
    viaje.imagenesDocs = hDocs.imagenes.map(i => i.blob);
  }

  const hIt = porNombre('itinerario');
  if (hIt) {
    const f = filas(hIt);
    const iCab = f.findIndex(r => r && Object.values(r).some(c => norm(c.texto) === 'donde estaremos'));
    if (iCab >= 0) {
      const cab = f[iCab];
      const col = n => +Object.keys(cab).find(k => norm(cab[k].texto).startsWith(n));
      const c = { traslado: col('traslado'), duracion: col('tiempo'), fecha: col('fecha'), lugar: col('donde'), salida: col('salida'), llegada: col('llegada'), noches: col('noches'), hacer: col('que hacer'), rp: col('presupuesto total rp'), clp: col('presupuesto total clp'), pago: col('fecha de pago') };
      for (let i = iCab + 1; i < f.length; i++) {
        const r = f[i];
        if (!r) continue;
        const g = k => { const t = r[c[k]]?.texto || ''; return t === '-' ? '' : t; };
        if (!g('lugar')) {
          if (Object.values(r).some(x => norm(x.texto) === 'total')) viaje.total = g('clp');
          continue;
        }
        const tramo = {};
        for (const k in c) tramo[k] = g(k);
        tramo.link = r[c.lugar].link || '';
        tramo.esEstadia = !/\s[-–→]\s/.test(tramo.lugar);
        tramo.hacer = tramo.hacer.replace(/\s+/g, ' ').trim();
        Object.assign(tramo, rangoFechas(tramo.fecha, anio));
        viaje.tramos.push(tramo);
      }
    }
  }

  const clave = s => norm(s).replace(/^\d+\s*\.?\s*/, '');
  const estadia = nombre => viaje.tramos.find(t => t.esEstadia && clave(t.lugar) === clave(nombre));

  const hAloj = porNombre('alojamientos');
  if (hAloj) {
    const f = filas(hAloj).filter(Boolean);
    const titulos = { destino: 'destino', alojamiento: 'nombre', direccion: 'direccion', entrada: 'entrada', 'hora de entrada': 'horaEntrada', salida: 'salida', 'hora de salida': 'horaSalida', noches: 'noches', reserva: 'reserva', 'n de reserva': 'codigo', telefono: 'telefono' };
    const cab = f.shift() || {};
    for (const r of f) {
      const hotel = {}, otros = [];
      for (const col in r) {
        const t = cab[col]?.texto || '';
        titulos[norm(t)] ? hotel[titulos[norm(t)]] = r[col].texto : otros.push([t, r[col].link || r[col].texto]);
      }
      const t = estadia(hotel.destino || '');
      if (t) t.hotel = { ...hotel, otros };
    }
  }

  for (const h of hojas) {
    if (h === hDocs || h === hIt || h === hAloj) continue;
    const tramo = estadia(clave(h.nombre).replace(/^programa\s+/, ''));
    const f = filas(h);
    const notas = [];
    const links = [], programa = [], campos = {};
    let prog = null, dia = '';
    f.forEach(r => {
      if (!r) return;
      // tabla "Día | Hora | Actividad"
      const porTitulo = t => Object.values(r).find(x => norm(x.texto) === t)?.col;
      if (porTitulo('hora') !== undefined && porTitulo('actividad') !== undefined) {
        prog = { dia: porTitulo('dia'), hora: porTitulo('hora'), act: porTitulo('actividad') };
        return;
      }
      if (prog && r[prog.act]) {
        dia = r[prog.dia]?.texto || dia;
        programa.push({ dia, hora: r[prog.hora]?.texto || '', act: r[prog.act].texto });
        return;
      }
      prog = null;
      const orden = Object.keys(r).sort((a, b) => a - b).map(k => r[k]);
      const etiqueta = norm(orden[0].texto).replace(':', '');
      if (['alojamiento', 'direccion', 'coordenadas'].includes(etiqueta) && orden[1]) {
        campos[etiqueta] = orden[1].texto;
        return;
      }
      const cs = Object.keys(r).sort((a, b) => a - b).map(k => r[k]);
      if (['fecha llegada', 'fecha salida', 'noches'].includes(norm(cs[0].texto))) cs.splice(0, 2);
      for (const x of cs) if (x.link) links.push({ titulo: x.texto, url: x.link });
      const txt = cs.filter(x => !x.link && !['que hacer?', 'pagina:'].includes(norm(x.texto))).map(x => x.texto).join(' · ');
      if (txt) notas.push(txt);
    });
    const contenido = { programa, notas, links, imagenes: h.imagenes.map(i => i.blob) };
    if (tramo) {
      // un destino puede tener varias pestañas: se suman
      for (const k in contenido) tramo[k] = [...(tramo[k] || []), ...contenido[k]];
      if (campos.coordenadas) tramo.coordenadas = campos.coordenadas;
      if (campos.alojamiento && !tramo.hotel) tramo.hotel = { nombre: campos.alojamiento, direccion: campos.direccion, otros: [] };
    }
    else viaje.extras.push({ nombre: h.nombre, ...contenido });
  }
  return viaje;
}

/* "4 - 8 mayo", "3 - 4 de mayo", "28 abril - 2 mayo" o "4 de mayo" */
function rangoFechas(texto, anio) {
  const t = norm(texto);
  const re = /(\d{1,2})\s*(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)?/g;
  const partes = [...t.matchAll(re)].slice(0, 2);
  if (!partes.length) return { desde: null, hasta: null };
  const ultimoMes = partes.map(p => p[2]).filter(Boolean).pop();
  if (!ultimoMes) return { desde: null, hasta: null };
  const fecha = p => {
    const m = MESES.indexOf(p[2] || ultimoMes);
    return `${anio}-${String(m + 1).padStart(2, '0')}-${p[1].padStart(2, '0')}`;
  };
  return { desde: fecha(partes[0]), hasta: fecha(partes[partes.length - 1]) };
}

'use strict';

const ANIO_VIAJE = 2027; // año del viaje (la planilla escribe las fechas sin año)
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- almacenamiento en el teléfono ---------- */
let dbP;
function db() {
  return dbP ||= new Promise((ok, mal) => {
    const r = indexedDB.open('luna', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
}
async function op(modo, fn) {
  const d = await db();
  return new Promise((ok, mal) => {
    const tx = d.transaction('kv', modo);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => ok(req.result);
    tx.onerror = tx.onabort = () => mal(tx.error);
  });
}
const leer = k => op('readonly', s => s.get(k));
const guardar = (k, v) => op('readwrite', s => s.put(v, k));
const borrar = k => op('readwrite', s => s.delete(k));

/* ---------- estado ---------- */
let config = null, viaje = null, archivos = [], meta = {}, sincronizando = false, errorSync = '';

/* ---------- sincronización ---------- */
async function pedir(cuerpo, cfg = config) {
  // Content-Type simple para que Google Apps Script acepte la petición desde otra página
  const r = await fetch(cfg.url, { method: 'POST', body: JSON.stringify({ clave: cfg.clave, ...cuerpo }), redirect: 'follow' });
  if (!r.ok) throw new Error('El conector respondió con error ' + r.status);
  let j;
  try { j = await r.json(); } catch { throw new Error('La respuesta no es del conector. Revisa la dirección y que el acceso sea "Cualquier usuario".'); }
  if (j.error) throw new Error(j.error);
  return j;
}
const deBase64 = (b64, type) => new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type });

const huella = () => JSON.stringify([viaje, archivos.map(a => [a.id, a.nombre, a.modificado])], (k, v) => v instanceof Blob ? v.size : v);
function repintar() { const y = scrollY; pintar(); scrollTo(0, y); }

async function sincronizar(silencioso) {
  if (sincronizando || !config) return;
  if (!navigator.onLine) { if (!silencioso) aviso('Sin internet: estás viendo la última copia guardada.'); return; }
  sincronizando = true; errorSync = '';
  // en automático no se redibuja la pantalla salvo que algo haya cambiado
  const callado = silencioso && !!viaje, antes = huella(), errorAntes = () => !!document.querySelector('.alerta');
  if (!callado) pintar();
  try {
    const m = await pedir({ accion: 'indice' });
    const planilla = deBase64(m.planilla, 'application/octet-stream');
    const nuevoViaje = armarViaje(await leerXlsx(await planilla.arrayBuffer()), ANIO_VIAJE);
    if (!nuevoViaje.tramos.length) throw new Error('No encontré la pestaña "Itinerario" con la columna "Donde estaremos".');
    let fallidos = 0;
    const lista = [];
    for (const [i, a] of m.archivos.entries()) {
      const previo = archivos.find(x => x.id === a.id);
      if (previo && previo.modificado === a.modificado && await leer('f:' + a.id)) { lista.push(a); continue; }
      aviso(`Descargando ${i + 1} de ${m.archivos.length}: ${a.nombre}`, true);
      try {
        const f = await pedir({ accion: 'archivo', id: a.id });
        await guardar('f:' + a.id, deBase64(f.datos, f.tipo));
        lista.push({ ...a, tipo: f.tipo });
      } catch (e) {
        fallidos++;
        if (previo) lista.push(previo);
      }
    }
    for (const viejo of archivos) if (!lista.some(x => x.id === viejo.id)) await borrar('f:' + viejo.id);
    viaje = nuevoViaje; archivos = lista; meta = { fecha: Date.now() };
    await guardar('viaje', viaje); await guardar('archivos', archivos); await guardar('meta', meta);
    try { await precargarMapa(viaje, (n, de) => aviso(`Guardando el mapa satelital para usarlo sin internet: ${n} de ${de}`, true)); } catch { /* el mapa simple funciona igual */ }
    if (!callado || fallidos || huella() !== antes) aviso(fallidos ? `Actualizado, pero ${fallidos} archivo(s) no se pudieron descargar. Intenta de nuevo.` : '✓ Todo guardado. Ya funciona sin internet.');
  } catch (e) {
    errorSync = e.message;
    if (!callado) aviso('No se pudo actualizar: ' + e.message);
  } finally {
    sincronizando = false;
    // el visor tapa la pantalla: redibujar debajo no afecta
    if (!callado || huella() !== antes || errorSync || errorAntes()) repintar();
  }
}

/* ---------- utilidades de vista ---------- */
let avisoT;
function aviso(texto, fijo) {
  const el = $('#aviso');
  el.textContent = texto; el.hidden = false;
  clearTimeout(avisoT);
  if (!fijo) avisoT = setTimeout(() => el.hidden = true, 4500);
}
let urls = [];
const urlDe = blob => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
const dia = iso => new Date(iso + 'T12:00:00');
const fmt = (iso, o = { day: 'numeric', month: 'short' }) => iso ? dia(iso).toLocaleDateString('es-CL', o) : '';
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const icono = n => ({
  inicio: '<path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"/>',
  ruta: '<path d="M6 19a2 2 0 100-4 2 2 0 000 4zM18 9a2 2 0 100-4 2 2 0 000 4zM8 17h7a3 3 0 000-6H9a3 3 0 010-6h7"/>',
  docs: '<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/>',
  nos: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M16 5a3 3 0 010 6M17.5 14.3c2.2.7 3.5 2.8 3.5 5.7"/>',
  avion: '<path d="M21 3L3 10.5l7 2.5 2.5 7zM10 13l5-5"/>',
  auto: '<path d="M4 16v-4l2-5h12l2 5v4H4zM6 16v3M18 16v3M4 12h16"/>',
  bote: '<path d="M3 15h18l-3 5H6zM12 3v12M12 4l6 8h-6M12 7l-5 5h5"/>',
  sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'
}[n]);
const svg = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icono(n)}</svg>`;
const iconoTraslado = t => /avi/i.test(t) ? 'avion' : /yate|botecito/i.test(t) ? 'bote' : /auto/i.test(t) ? 'auto' : /bote/i.test(t) ? 'bote' : 'auto';
const idDrive = url => url?.match(/(?:\/d\/|[?&]id=)([\w-]{20,})/)?.[1];
const enlaceWeb = (url, texto, clase = 'boton claro') => /^https?:\/\//i.test(url) ? `<a class="${clase}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(texto)}</a>` : '';
const copiable = v => `<button class="copiar" data-copiar="${esc(v)}">${esc(v)}</button>`;

function cabecera(titulo, sub, atras) {
  return `<header class="cabecera">
    ${atras ? `<a class="atras" href="${atras}">‹ Volver</a>` : ''}
    <svg class="sol" viewBox="0 0 120 120" aria-hidden="true"><circle cx="66" cy="50" r="40" fill="#ffd36b" opacity=".25"/><circle cx="66" cy="50" r="23" fill="#ffc34d"/></svg>
    <h1>${esc(titulo)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}
    <svg class="olas" viewBox="0 0 400 60" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 14C50 0 90 0 140 12s90 12 140 0 80-12 120-2v50H0z" fill="#2bbfc4"/>
      <path d="M0 24c50-10 100-8 160 0s130 8 240-8v44H0z" fill="#1e9fc4" opacity=".55"/>
      <path d="M0 40c60-16 130-12 200-4s140 4 200-10v34H0z" fill="#ffd45e"/>
      <path d="M0 55c70-9 140-7 210-1s130 2 190-5v11H0z" fill="var(--fondo)"/>
    </svg>
    <svg class="palma" viewBox="0 0 80 100" aria-hidden="true">
      <path d="M44 100C46 78 44 58 36 40" fill="none" stroke="#8a5a2b" stroke-width="6" stroke-linecap="round"/>
      <path d="M36 40C24 26 10 26 2 38c14-4 24-2 34 2zM36 40C30 22 34 10 46 4c-2 14-4 24-10 36zM36 40c10-14 26-16 38-6-16-2-26 1-38 6zM36 40c14-2 26 6 30 20-10-10-18-15-30-20zM36 40C22 40 14 50 12 62c8-10 14-16 24-22z" fill="#17924a" stroke="#17924a" stroke-width="2" stroke-linejoin="round"/>
    </svg></header>`;
}
const estadias = () => viaje.tramos.map((t, i) => ({ ...t, i })).filter(t => t.esEstadia);
const nombreLimpio = n => n.replace(/\.(pdf|png|jpe?g|heic|webp)$/i, '').replace(/^(copia de|copy of)\s+/i, '').replace(/\s*\(\d+\)$/, '').replace(/_+/g, ' ').trim();
function filaArchivo(a) {
  return `<button class="archivo" data-archivo="${esc(a.id)}">${svg('docs')}<span><b>${esc(nombreLimpio(a.nombre))}</b><small>${esc((a.tipo || '').includes('pdf') ? 'PDF' : 'Archivo')} · toca para ver y bajar en PDF</small></span><i>›</i></button>`;
}
function botonTraslado(t) {
  const a = archivos.find(x => x.id === idDrive(t.link));
  if (a) return `<button class="boton" data-archivo="${esc(a.id)}">Ver pasaje</button>`;
  return enlaceWeb(t.link, 'Abrir enlace (requiere internet)');
}
function tarjetaTraslado(t) {
  return `<article class="traslado"><span class="ic">${svg(iconoTraslado(t.traslado))}</span><div>
    <b>${esc(t.lugar)}</b>
    <small>${esc([t.traslado, fmt(t.desde, { weekday: 'short', day: 'numeric', month: 'short' }) || t.fecha, t.duracion].filter(Boolean).join(' · '))}</small>
    ${t.salida || t.llegada ? `<div class="horas">${t.salida ? `<span><em>Sale</em>${esc(t.salida)}</span>` : ''}${t.llegada ? `<span><em>Llega</em>${esc(t.llegada)}</span>` : ''}</div>` : ''}
    ${t.hacer ? `<p>${esc(t.hacer)}</p>` : ''}${botonTraslado(t)}</div></article>`;
}
function tarjetaEstadia(t, hoy) {
  const actual = t.desde <= hoy && hoy < t.hasta;
  return `<a class="estadia${actual ? ' actual' : ''}" href="#/lugar/${t.i}">
    <span class="fecha"><b>${t.desde ? dia(t.desde).getDate() : ''}</b>${fmt(t.desde, { month: 'short' })}</span>
    <span class="info"><b>${esc(t.lugar)}</b><small>${esc([t.fecha, t.noches && t.noches + (t.noches === '1' ? ' noche' : ' noches')].filter(Boolean).join(' · '))}</small>${actual ? '<em>Están aquí</em>' : ''}</span><i>›</i></a>`;
}

/* ---------- pantallas ---------- */
function pantallaConectar() {
  return `${cabecera('Luna de Miel vWT', 'Conecta la app con su planilla (solo una vez)')}
  <section><form id="f-conectar" class="tarjeta">
    <label>Dirección del conector<input name="url" type="url" required placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>
    <label>Clave privada<input name="clave" type="password" required autocomplete="off"></label>
    <button class="boton grande">Conectar y descargar</button>
    <p class="nota">Necesitas internet esta primera vez. Los pasos para obtener ambos datos están en el archivo LEEME.</p>
  </form></section>`;
}

function pantallaInicio() {
  const hoy = hoyISO(), e = estadias();
  const fechas = viaje.tramos.flatMap(t => [t.desde, t.hasta]).filter(Boolean).sort();
  const ini = fechas[0], fin = fechas.at(-1);
  const faltan = ini ? Math.round((dia(ini) - dia(hoy)) / 86400000) : 0;
  const actual = e.find(t => t.desde <= hoy && hoy < t.hasta);
  const proximos = viaje.tramos.map((t, i) => ({ ...t, i })).filter(t => !t.esEstadia && t.desde >= hoy).slice(0, 2);
  let cuenta;
  if (faltan > 0) cuenta = `<b>${faltan}</b><span>${faltan === 1 ? 'día' : 'días'} para despegar</span>`;
  else if (hoy <= fin) cuenta = `<b>${1 - faltan}</b><span>día de luna de miel</span>`;
  else cuenta = `<b>♥</b><span>¡Qué viaje!</span>`;
  const noches = e.reduce((s, t) => s + (+t.noches || 0), 0);
  return `${cabecera('Luna de Miel vWT', viaje.personas.join(' & ') + (ini ? ` · ${fmt(ini)} – ${fmt(fin)} ${dia(fin).getFullYear()}` : ''))}
  <section>
    <div class="cuenta">${cuenta}<small>${e.length} destinos · ${noches} noches</small></div>
    <h2>El recorrido</h2>
    <div class="selector" role="tablist">${[['mapa', 'Mapa'], ['tabla', 'Tabla']].map(([v, n]) => `<button role="tab" aria-selected="${vistaInicio === v}" data-vista="${v}">${n}</button>`).join('')}</div>
    ${vistaInicio === 'mapa' ? `<div>${htmlMapa()}</div>
    <p class="nota">Toca un punto para ver el resumen y tócalo otra vez para el detalle. Pellizca para acercar.</p>` : htmlTabla()}
    ${actual ? `<h2>Hoy</h2>${tarjetaEstadia(actual, hoy)}` : ''}
    ${proximos.length ? `<h2>${faltan > 0 ? 'Así comienza' : 'Próximos traslados'}</h2>${proximos.map(tarjetaTraslado).join('')}` : ''}
    <h2>Destinos</h2>
    <div class="ruta">${e.map(t => `<a href="#/lugar/${t.i}">${svg(/yate|botecito/i.test(t.lugar) ? 'bote' : 'sol')}<b>${esc(t.lugar)}</b><small>${fmt(t.desde)}</small></a>`).join('')}</div>
    <p class="estado">${sincronizando ? 'Actualizando…' : meta.fecha ? 'Guardado en el teléfono · actualizado ' + new Date(meta.fecha).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</p>
    <button class="boton claro ancho" data-accion="actualizar" ${sincronizando ? 'disabled' : ''}>↻ Actualizar desde la planilla</button>
    ${errorSync ? `<p class="alerta">${esc(errorSync)}</p>` : ''}
    ${/clave/i.test(errorSync) ? '<button class="boton claro ancho" data-accion="desconectar">Escribir la clave nueva</button>' : ''}
  </section>`;
}

function resumenPunto(p) {
  const t = viaje.tramos[p.estadia];
  const horario = x => [x.salida && 'Sale ' + x.salida, x.llegada && 'llega ' + x.llegada].filter(Boolean).join(' · ');
  const linea = x => `<li><b>${esc(x.traslado)}</b> ${esc(x.lugar)}${horario(x) ? `<small>${esc(horario(x))}</small>` : ''}</li>`;
  if (!t) {
    const vuelos = viaje.tramos.filter(x => !x.esEstadia && claveLugar(x.lugar).includes(p.k));
    return `<h3>${esc(p.nombre)}</h3><p>Inicio y fin del viaje</p><ul>${vuelos.map(linea).join('')}</ul><button class="boton ancho" data-mapa="detalle">Ver itinerario ›</button>`;
  }
  let llegada = null;
  for (let i = p.estadia - 1; i >= 0 && !viaje.tramos[i].esEstadia && !llegada; i--) llegada = viaje.tramos[i];
  return `<h3>${p.numero}. ${esc(t.lugar)}</h3>
    <p>${esc(t.fecha)}${t.noches ? ` · ${esc(t.noches)} ${t.noches === '1' ? 'noche' : 'noches'}` : ''}</p>
    ${t.hotel ? `<p class="hotel"><b>${esc(t.hotel.nombre)}</b>${t.hotel.horaEntrada ? `<small>Entrada ${esc(t.hotel.horaEntrada)}${t.hotel.horaSalida ? ' · Salida ' + esc(t.hotel.horaSalida) : ''}</small>` : ''}</p>` : ''}
    ${llegada ? `<ul>${linea(llegada)}</ul>` : ''}
    ${t.hacer ? `<p class="corto">${esc(t.hacer)}</p>` : ''}
    <div class="botones"><button class="boton claro" data-mapa="cerca">Ver de cerca</button><button class="boton" data-mapa="detalle">Ver todo el detalle ›</button></div>`;
}

function htmlPrograma(t) {
  const p = t.programa || [];
  if (!p.length) return '';
  const dias = {};
  for (const x of p) (dias[x.dia] ||= []).push(x);
  return `<h2>Programa</h2>${Object.entries(dias).map(([d, l]) => `<div class="tarjeta programa">${d ? `<h3>${esc(d)}</h3>` : ''}<ol>${l.map(x => `<li><time>${esc(x.hora)}</time><span>${esc(x.act)}</span></li>`).join('')}</ol></div>`).join('')}`;
}

const urlEn = v => String(v).match(/https?:\/\/\S+/i)?.[0] || '';
const esBooking = u => /(^|\.|\/)booking\.com/i.test(u);
const tieneBooking = t => (t.hotel?.otros || []).some(([, v]) => esBooking(urlEn(v)));
function htmlHotel(t) {
  const h = t.hotel;
  if (!h) return '';
  const dato = (titulo, v) => v ? `<dt>${esc(titulo)}</dt><dd>${esc(v)}</dd>` : '';
  const mapa = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${h.nombre}, ${h.direccion || t.lugar}`);
  return `<h2>Alojamiento</h2><div class="tarjeta"><h3>${esc(h.nombre)}</h3><dl>
    ${h.direccion ? `<dt>Dirección</dt><dd>${copiable(h.direccion)}</dd>` : ''}
    ${dato('Entrada', [h.entrada, h.horaEntrada].filter(Boolean).join(' · '))}
    ${dato('Salida', [h.salida, h.horaSalida].filter(Boolean).join(' · '))}
    ${dato('Noches', h.noches)}${dato('Reserva', h.reserva)}${dato('N° de reserva', h.codigo)}${dato('Teléfono', h.telefono)}
    ${(h.otros || []).filter(([, v]) => !urlEn(v)).map(([k, v]) => dato(k, v)).join('')}</dl>
    ${(h.otros || []).filter(([, v]) => urlEn(v)).map(([k, v]) => enlaceWeb(urlEn(v), esBooking(urlEn(v)) ? 'Abrir en Booking (con internet)' : `Abrir ${k} (con internet)`, 'boton ancho')).join('')}
    ${enlaceWeb(mapa, 'Abrir en Google Maps (con internet)', 'boton claro ancho')}</div>`;
}

let vistaInicio = 'mapa';
function htmlTabla() {
  const cols = [['Fecha', t => t.fecha], ['Noches', t => t.noches], ['Traslado', t => t.traslado], ['Duración', t => t.duracion], ['Sale', t => t.salida], ['Llega', t => t.llegada],
    ['Alojamiento', t => t.hotel?.nombre], ['Dirección', t => t.hotel?.direccion], ['Entrada', t => [t.hotel?.entrada, t.hotel?.horaEntrada].filter(Boolean).join(' · ')],
    ['Salida alojamiento', t => [t.hotel?.salida, t.hotel?.horaSalida].filter(Boolean).join(' · ')], ['Reserva', t => t.hotel?.reserva], ['Qué hacer', t => t.hacer],
    ['Presupuesto RP', t => t.rp], ['Presupuesto CLP', t => t.clp], ['Pago', t => t.pago]];
  return `<div class="tabla"><table><thead><tr><th>Lugar</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>
    ${viaje.tramos.map((t, i) => `<tr class="${t.esEstadia ? 'est' : ''}"><th>${t.esEstadia ? `<a href="#/lugar/${i}">${esc(t.lugar)} ›</a>` : esc(t.lugar)}</th>${cols.map(([n, f]) => { const v = t.esEstadia && n === 'Traslado' ? '' : f(t) || ''; return `<td class="${n === 'Qué hacer' || n === 'Dirección' ? 'ancha' : ''}">${esc(v)}</td>`; }).join('')}</tr>`).join('')}
    ${viaje.total ? `<tr class="total"><th>Total</th>${cols.map(([n]) => `<td>${n === 'Presupuesto CLP' ? esc(viaje.total) : ''}</td>`).join('')}</tr>` : ''}
  </tbody></table></div><p class="nota">Desliza hacia los lados para ver todas las columnas.</p>`;
}

function htmlImagenes(t, i) {
  if (!t.imagenes?.length || (tieneBooking(t) && !t.programa?.length)) return '';
  const fotos = `<div class="imagenes">${t.imagenes.map((b, n) => `<img src="${urlDe(b)}" alt="${esc(t.lugar)}, imagen ${n + 1}" data-imagen="lugar:${i}:${n}">`).join('')}</div><p class="nota">Toca una imagen para ampliarla o bajarla en PDF.</p>`;
  return htmlPrograma(t)
    ? `<details><summary>Ver pantallazos originales</summary>${fotos}</details>`
    : `<h2>Reserva</h2>${fotos}`;
}

function pantallaItinerario() {
  const hoy = hoyISO();
  return `${cabecera('Itinerario', 'Día a día, de principio a fin')}<section class="linea">
    ${viaje.tramos.map((t, i) => t.esEstadia ? tarjetaEstadia({ ...t, i }, hoy) : tarjetaTraslado(t)).join('')}</section>`;
}

function pantallaLugar(i) {
  const t = viaje.tramos[i];
  if (!t?.esEstadia) return pantallaItinerario();
  const e = estadias(), pos = e.findIndex(x => x.i === +i);
  const llegada = viaje.tramos.slice(e[pos - 1] ? e[pos - 1].i + 1 : 0, +i);
  const salida = viaje.tramos.slice(+i + 1, e[pos + 1]?.i ?? viaje.tramos.length);
  const partes = t.hacer.replace(/\.$/, '').split(/,\s*|\s+y\s+(?=escuchar)/);
  const hechos = new Set(leerHechos());
  const actividades = partes.length > 2
    ? `<ul class="lista">${partes.map(p => { const k = t.lugar + '|' + p; const txt = p.charAt(0).toUpperCase() + p.slice(1); return `<li><label><input type="checkbox" data-hecho="${esc(k)}" ${hechos.has(k) ? 'checked' : ''}><span>${esc(txt)}</span></label></li>`; }).join('')}</ul>`
    : t.hacer ? `<p>${esc(t.hacer)}</p>` : '<p class="nota">Aún no hay ideas anotadas.</p>';
  return `${cabecera(t.lugar, `${fmt(t.desde, { weekday: 'long', day: 'numeric', month: 'long' })} → ${fmt(t.hasta, { weekday: 'long', day: 'numeric', month: 'long' })}`, '#/itinerario')}
  <section>
    ${llegada.length ? `<h2>Cómo llegamos</h2>${llegada.map(tarjetaTraslado).join('')}` : ''}
    ${htmlHotel(t)}
    ${htmlPrograma(t)}
    ${htmlImagenes(t, i)}
    ${(t.links || []).map(l => enlaceWeb(l.url, l.titulo + ' ↗', 'boton claro ancho')).join('')}
    ${t.notas?.length ? `<h2>Notas</h2><div class="tarjeta">${t.notas.map(n => `<p>${esc(n)}</p>`).join('')}</div>` : ''}
    <h2>Qué hacer</h2><div class="tarjeta">${actividades}</div>
    ${t.clp || t.rp || t.pago ? `<h2>Alojamiento y pago</h2><div class="tarjeta"><dl>
      ${t.rp ? `<dt>En rupias</dt><dd>Rp ${esc(t.rp.replace('$', ''))}</dd>` : ''}
      ${t.clp ? `<dt>En pesos</dt><dd>${esc(t.clp)}</dd>` : ''}
      ${t.pago ? `<dt>Pago</dt><dd>${esc(t.pago)}</dd>` : ''}</dl></div>` : ''}
    ${salida.length ? `<h2>Cómo seguimos</h2>${salida.map(tarjetaTraslado).join('')}` : ''}
  </section>`;
}
function leerHechos() { try { return JSON.parse(localStorage.getItem('hechos')) || []; } catch { return []; } }

function pantallaDocumentos() {
  const grupos = {};
  for (const a of archivos) (grupos[a.carpeta] ||= []).push(a);
  const fin = viaje.tramos.map(t => t.hasta).filter(Boolean).sort().at(-1);
  const limite = fin ? dia(fin) : new Date();
  limite.setMonth(limite.getMonth() + 6);
  const vence = d => {
    const m = d.vence.match(/(\d+)\/(\d+)\/(\d{4})/);
    if (!m) return { clase: '', texto: d.estado };
    const f = new Date(+m[3], m[2] - 1, +m[1]);
    if (f < new Date()) return { clase: 'mal', texto: 'Vencido' };
    if (/pasaporte/i.test(d.nombre) && f < limite) return { clase: 'ojo', texto: 'Menos de 6 meses' };
    return { clase: 'bien', texto: d.estado || 'Vigente' };
  };
  const personas = [...new Set(viaje.documentos.map(d => d.quien))];
  return `${cabecera('Documentos', 'Todo a mano, incluso sin señal')}<section>
    ${Object.keys(grupos).sort().map(g => `<h2>${esc(g)}</h2>${grupos[g].map(filaArchivo).join('')}`).join('') || '<p class="nota">No hay archivos descargados todavía.</p>'}
    ${viaje.imagenesDocs.length ? `<h2>Imágenes de la planilla</h2><div class="imagenes dos">${viaje.imagenesDocs.map((b, n) => `<img src="${urlDe(b)}" alt="Documento ${n + 1}" data-imagen="docs:0:${n}">`).join('')}</div>` : ''}
    ${personas.map(p => `<h2>Vencimientos · ${esc(p)}</h2><div class="tarjeta">${viaje.documentos.filter(d => d.quien === p).map(d => { const v = vence(d); return `<div class="vence"><span><b>${esc(d.nombre)}</b><small>Vence ${esc(d.vence)}${d.accion ? ' · ' + esc(d.accion) : ''}</small></span><em class="${v.clase}">${esc(v.texto)}</em></div>`; }).join('')}</div>`).join('')}
  </section>`;
}

function pantallaNosotros() {
  const contacto = (campo, v) => {
    const num = v.replace(/\D/g, '');
    if (/tel|fono|celular|emergencia/i.test(campo) && num.length > 7) return `<div class="acciones"><a href="tel:+${num}">Llamar</a><a href="https://wa.me/${num}" target="_blank" rel="noopener noreferrer">WhatsApp</a></div>`;
    if (/^\S+@\S+\.\S+$/.test(v)) return `<div class="acciones"><a href="mailto:${esc(v)}">Escribir</a></div>`;
    return '';
  };
  const conPago = viaje.tramos.filter(t => t.clp && t.clp !== '$0');
  return `${cabecera('Nosotros', 'Datos personales y presupuesto')}<section>
    ${viaje.personas.map((p, n) => `<h2>${esc(p)}</h2><div class="tarjeta"><dl>${viaje.datos.filter(d => d.valores[n]).map(d => `<dt>${esc(d.campo)}</dt><dd>${copiable(d.valores[n])}${contacto(d.campo, d.valores[n])}</dd>`).join('')}</dl></div>`).join('')}
    <p class="nota">Toca un dato para copiarlo.</p>
    ${viaje.extras.filter(x => x.notas.length || x.imagenes.length || x.links.length).map((x, n) => `<h2>${esc(x.nombre)}</h2><div class="tarjeta">${x.notas.map(t => `<p>${esc(t)}</p>`).join('')}${x.links.map(l => enlaceWeb(l.url, l.titulo + ' ↗')).join('')}<div class="imagenes">${x.imagenes.map((b, k) => `<img src="${urlDe(b)}" alt="${esc(x.nombre)}" data-imagen="extra:${n}:${k}">`).join('')}</div></div>`).join('')}
    <h2>Presupuesto</h2><div class="tarjeta">${conPago.map(t => `<div class="vence"><span><b>${esc(t.lugar)}</b><small>${esc(t.pago || 'Sin fecha de pago')}</small></span><strong>${esc(t.clp)}</strong></div>`).join('')}
      ${viaje.total ? `<div class="vence total"><span><b>Total</b></span><strong>${esc(viaje.total)}</strong></div>` : ''}</div>
    <h2>La app</h2><div class="tarjeta">
      <button class="boton ancho" data-accion="actualizar">↻ Actualizar ahora</button>
      <p class="nota">Se actualiza sola al abrirla, al volver a ella y cada 5 minutos mientras está abierta, si hay internet.</p></div>
  </section>`;
}

function pintar() {
  const [, ruta = '', id] = location.hash.split('/');
  urls.forEach(URL.revokeObjectURL); urls = [];
  const nav = $('#nav');
  if (!config || !viaje) {
    nav.hidden = true;
    if (!config) $('#vista').innerHTML = pantallaConectar();
    else $('#vista').innerHTML = `${cabecera('Luna de Miel vWT', sincronizando ? 'Descargando el viaje…' : 'Falta la primera descarga')}<section>
      ${errorSync ? `<p class="alerta">${esc(errorSync)}</p>` : ''}
      <button class="boton grande" data-accion="actualizar" ${sincronizando ? 'disabled' : ''}>Descargar ahora</button>
      <button class="boton claro ancho" data-accion="desconectar">Cambiar dirección o clave</button></section>`;
    return;
  }
  const pantallas = { '': pantallaInicio, itinerario: pantallaItinerario, lugar: () => pantallaLugar(id), documentos: pantallaDocumentos, nosotros: pantallaNosotros };
  $('#vista').innerHTML = (pantallas[ruta] || pantallaInicio)();
  const activa = ruta === 'lugar' ? 'itinerario' : ruta;
  if ($('#mapa')) iniciarMapa(viaje, resumenPunto);
  nav.hidden = false;
  nav.innerHTML = [['', 'inicio', 'Inicio'], ['itinerario', 'ruta', 'Itinerario'], ['documentos', 'docs', 'Documentos'], ['nosotros', 'nos', 'Nosotros']]
    .map(([r, ic, t]) => `<a href="#/${r}" class="${r === activa ? 'activo' : ''}">${svg(ic)}<span>${t}</span></a>`).join('');
}

/* ---------- imagen -> PDF (A4) ---------- */
async function imagenAPdf(blob) {
  const img = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0);
  const jpg = new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.95))).arrayBuffer());
  const [pw, ph] = img.width > img.height ? [842, 595] : [595, 842];
  const f = Math.min((pw - 56) / img.width, (ph - 56) / img.height);
  const w = img.width * f, h = img.height * f;
  const dibujo = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((pw - w) / 2).toFixed(2)} ${((ph - h) / 2).toFixed(2)} cm /I Do Q`;
  const partes = [], pos = [];
  let largo = 0;
  const poner = x => { const b = typeof x === 'string' ? new TextEncoder().encode(x) : x; partes.push(b); largo += b.length; };
  const objeto = (n, ...contenido) => { pos[n] = largo; poner(`${n} 0 obj\n`); contenido.forEach(poner); poner('\nendobj\n'); };
  poner('%PDF-1.4\n');
  objeto(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objeto(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objeto(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`);
  objeto(4, `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream');
  objeto(5, `<< /Length ${dibujo.length} >>\nstream\n${dibujo}\nendstream`);
  const xref = largo;
  poner('xref\n0 6\n0000000000 65535 f \n' + [1, 2, 3, 4, 5].map(n => String(pos[n]).padStart(10, '0') + ' 00000 n \n').join(''));
  poner(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(partes, { type: 'application/pdf' });
}

/* ---------- visor de archivos ---------- */
let enVisor = null, pdfTurno = 0;
async function abrir(blob, nombre) {
  const turno = ++pdfTurno;
  const comoPdf = b => new File([b], nombre.replace(/\.(pdf|png|jpe?g|heic|webp)$/i, '') + '.pdf', { type: 'application/pdf' });
  const boton = $('#visor-guardar');
  enVisor = null; boton.disabled = true;
  if (blob.type === 'application/pdf') { enVisor = comoPdf(blob); boton.disabled = false; }
  else if (blob.type.startsWith('image/')) {
    imagenAPdf(blob).then(p => { if (turno === pdfTurno) enVisor = comoPdf(p); })
      .catch(() => { if (turno === pdfTurno) enVisor = new File([blob], nombre, { type: blob.type }); })
      .finally(() => { if (turno === pdfTurno) boton.disabled = false; });
  } else { enVisor = new File([blob], nombre, { type: blob.type }); boton.disabled = false; }
  const cuerpo = $('#visor-cuerpo');
  $('#visor-titulo').textContent = nombre;
  cuerpo.innerHTML = ''; $('#visor').hidden = false; document.body.classList.add('fijo');
  if (blob.type.startsWith('image/')) {
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    img.onclick = () => img.classList.toggle('zoom');
    cuerpo.append(img);
  } else if (blob.type === 'application/pdf') {
    cuerpo.innerHTML = '<p class="nota">Abriendo…</p>';
    try {
      const pdfjs = await import('./pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = './pdf.worker.min.mjs';
      const pdf = await pdfjs.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false }).promise;
      if (turno !== pdfTurno) return;
      cuerpo.innerHTML = '';
      for (let n = 1; n <= pdf.numPages; n++) {
        const pag = await pdf.getPage(n);
        const base = pag.getViewport({ scale: 1 });
        const vp = pag.getViewport({ scale: Math.min(1400 / base.width, 3) });
        const c = document.createElement('canvas');
        c.width = vp.width; c.height = vp.height;
        c.onclick = () => c.classList.toggle('zoom');
        if (turno !== pdfTurno) return;
        cuerpo.append(c);
        await pag.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      }
    } catch (e) {
      cuerpo.innerHTML = '<p class="nota">No se pudo mostrar aquí. Usa "Descargar" para abrirlo.</p>';
    }
  } else cuerpo.innerHTML = '<p class="nota">Usa "Descargar" para abrir este archivo.</p>';
}
function cerrarVisor() { pdfTurno++; $('#visor').hidden = true; document.body.classList.remove('fijo'); $('#visor-cuerpo').innerHTML = ''; }
async function descargar() {
  if (!enVisor) return;
  // En iPhone, "compartir" permite Guardar en Archivos; en el resto se descarga directo.
  const movilApple = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (movilApple && navigator.canShare?.({ files: [enVisor] })) {
    try { await navigator.share({ files: [enVisor] }); } catch { /* cancelado */ }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(enVisor); a.download = enVisor.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ---------- eventos ---------- */
document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-archivo],[data-imagen],[data-copiar],[data-accion],[data-vista]');
  if (!el) return;
  const d = el.dataset;
  if (d.vista) { vistaInicio = d.vista; const y = scrollY; pintar(); scrollTo(0, y); }
  else if (d.archivo) {
    const a = archivos.find(x => x.id === d.archivo), blob = await leer('f:' + d.archivo);
    blob ? abrir(blob, nombreLimpio(a.nombre)) : aviso('Ese archivo aún no está descargado. Actualiza con internet.');
  } else if (d.imagen) {
    const [tipo, i, n] = d.imagen.split(':');
    const extras = viaje.extras.filter(x => x.notas.length || x.imagenes.length || x.links.length);
    const blob = tipo === 'lugar' ? viaje.tramos[i].imagenes[n] : tipo === 'docs' ? viaje.imagenesDocs[n] : extras[i].imagenes[n];
    abrir(blob, `${tipo === 'lugar' ? viaje.tramos[i].lugar : tipo === 'docs' ? 'Carnet' : 'Documento'} ${+n + 1}`);
  } else if (d.copiar) {
    try { await navigator.clipboard.writeText(d.copiar); aviso('Copiado: ' + d.copiar); } catch { aviso('No se pudo copiar'); }
  } else if (d.accion === 'actualizar') sincronizar(false);
  else if (d.accion === 'desconectar' && confirm('Se borrará la copia guardada en este teléfono. ¿Seguir?')) {
    await op('readwrite', s => s.clear());
    localStorage.removeItem('hechos');
    config = viaje = null; archivos = []; meta = {}; location.hash = ''; pintar();
  }
});
document.addEventListener('change', ev => {
  const k = ev.target.dataset?.hecho;
  if (!k) return;
  const s = new Set(leerHechos());
  ev.target.checked ? s.add(k) : s.delete(k);
  try { localStorage.setItem('hechos', JSON.stringify([...s])); } catch { /* sin espacio */ }
});
document.addEventListener('submit', async ev => {
  if (ev.target.id !== 'f-conectar') return;
  ev.preventDefault();
  const f = new FormData(ev.target);
  const url = f.get('url').trim();
  if (!url.startsWith('https://script.google.com/')) return aviso('La dirección debe comenzar con https://script.google.com/');
  config = { url, clave: f.get('clave').trim() };
  await guardar('config', config);
  navigator.storage?.persist?.();
  pintar(); sincronizar(false);
});
$('#visor-cerrar').onclick = cerrarVisor;
$('#visor-guardar').onclick = descargar;
window.addEventListener('hashchange', () => { cerrarVisor(); pintar(); scrollTo(0, 0); });
const refrescar = (espera = 30000) => { if (!document.hidden && (!meta.fecha || Date.now() - meta.fecha > espera)) sincronizar(true); };
window.addEventListener('online', () => refrescar(0));
setInterval(() => refrescar(5 * 60000 - 1000), 60000);
document.addEventListener('visibilitychange', () => refrescar());

(async () => {
  [config, viaje, archivos, meta] = await Promise.all([leer('config'), leer('viaje'), leer('archivos'), leer('meta')]);
  archivos ||= []; meta ||= {};
  pintar();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
  sincronizar(true);
})();

/* Mapa del recorrido: funciona sin internet, con zoom, arrastre y detalle de cada punto. */
'use strict';

// [latitud, longitud]. Para un lugar nuevo: fila "Coordenadas | -8.5, 115.2" en la pestaña del destino.
const LUGARES = {
  'santiago': [-33.39, -70.79], 'sidney': [-33.87, 151.21], 'denpasar': [-8.75, 115.17], 'ubud': [-8.507, 115.263],
  'nusa lembongan': [-8.68, 115.45], 'islas gili': [-8.355, 116.08], 'lombok': [-8.87, 116.16],
  'labuan bajo': [-8.50, 119.88], 'yate': [-8.65, 119.58], 'botecito': [-8.65, 119.58], 'uluwatu': [-8.83, 115.09]
};
const claveLugar = n => norm(n).replace('sydney', 'sidney');

/* ---------- imágenes satelitales (se guardan en el teléfono) ---------- */
const SATELITE = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020/default/WGS84';
const teselas = new Map(); // clave -> dirección lista para mostrar
const pidiendo = new Map();
const lado = z => 180 / 2 ** z; // grados que cubre una tesela
function claveTesela(z, fila, col) { const n = 2 ** (z + 1); return `${z}/${fila}/${((col % n) + n) % n}`; }
const columna = (z, x) => Math.floor((x + 180) / lado(z)); // x puede pasar de 180 (Pacífico al centro)
const filaT = (z, y) => Math.floor((y + 90) / lado(z));

function pedirTesela(clave) {
  if (teselas.has(clave)) return Promise.resolve(true);
  if (pidiendo.has(clave)) return pidiendo.get(clave);
  const p = (async () => {
    let blob = await leer('t:' + clave);
    if (!blob) {
      if (!navigator.onLine) return false;
      try {
        const r = await fetch(`${SATELITE}/${clave}.jpg`);
        if (!r.ok) return false;
        blob = await r.blob();
        await guardar('t:' + clave, blob);
      } catch {
        teselas.set(clave, `${SATELITE}/${clave}.jpg`); // se muestra con internet aunque no se pueda guardar
        return true;
      }
    }
    teselas.set(clave, URL.createObjectURL(blob));
    return true;
  })().catch(() => false).finally(() => pidiendo.delete(clave));
  pidiendo.set(clave, p);
  return p;
}

/* Descarga de una vez lo necesario para ver el recorrido sin internet. */
async function precargarMapa(viaje, avance) {
  const claves = new Set();
  const caja = (z, x1, x2, y1, y2) => {
    for (let f = filaT(z, y1); f <= filaT(z, y2); f++) for (let c = columna(z, x1); c <= columna(z, x2); c++) claves.add(claveTesela(z, f, c));
  };
  caja(2, 45, 350, -89, 89);
  caja(3, 100, 295, -20, 50);
  caja(5, 110, 155, 3, 40);
  caja(7, 114, 121, 7.5, 10);
  caja(8, 114.4, 120.5, 7.8, 9.4);
  caja(9, 114.8, 116.6, 8, 9.2);
  for (const p of construirRuta(viaje).puntos) {
    caja(9, p.x - .35, p.x + .35, p.y - .35, p.y + .35);
    caja(11, p.x - .12, p.x + .12, p.y - .12, p.y + .12);
    caja(12, p.x - .05, p.x + .05, p.y - .05, p.y + .05);
  }
  const faltan = [];
  const guardadas = new Set(await op('readonly', s => s.getAllKeys(IDBKeyRange.bound('t:', 't:\uffff'))));
  for (const c of claves) if (!guardadas.has('t:' + c)) faltan.push(c);
  if (!faltan.length || !navigator.onLine) return;
  let hechas = 0, fallos = 0;
  const cola = [...faltan];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (cola.length && fallos < 12) {
      if (!await pedirTesela(cola.shift())) fallos++;
      if (++hechas % 20 === 0) avance(hechas, faltan.length);
    }
  }));
}

// Nombres sobre el mapa: [texto, latitud, longitud, ancho máximo de la vista en grados]
const ROTULOS = [
  ['Océano Pacífico', -12, -140, 300, 30], ['Chile', -27, -70, 300, 60], ['Australia', -24, 134, 300, 60], ['Nueva Zelanda', -43, 172, 130, 10], ['Océano Índico', -12.5, 113, 60, 8],
  ['Java', -7.6, 112.6, 14], ['Bali', -8.33, 115.05, 9, .25], ['Lombok', -8.55, 116.42, 9], ['Sumbawa', -8.65, 117.9, 14], ['Flores', -8.6, 121.0, 14], ['Sumba', -9.65, 120.0, 14],
  ['Komodo', -8.56, 119.45, 2.5], ['Rinca', -8.72, 119.69, 2.5], ['Gili Trawangan', -8.35, 116.038, .5], ['Gili Meno', -8.35, 116.058, .25], ['Gili Air', -8.358, 116.082, .5], ['Nusa Penida', -8.74, 115.54, 2], ['Nusa Lembongan', -8.68, 115.445, .5],
  ['Tegallalang', -8.433, 115.279, .6], ['Tirta Empul', -8.415, 115.315, .6], ['Monkey Forest', -8.519, 115.259, .3], ['Goa Gajah', -8.523, 115.287, .3],
  ['Devil’s Tears', -8.691, 115.43, .2], ['Dream Beach', -8.699, 115.437, .12],
  ['Selong Belanak', -8.871, 116.160, .6], ['Bukit Merese', -8.914, 116.320, .6], ['Kuta Lombok', -8.895, 116.28, .6],
  ['Padar', -8.655, 119.58, 1], ['Pink Beach', -8.60, 119.52, .7], ['Manta Point', -8.54, 119.61, .7], ['Kelor', -8.45, 119.86, .5], ['Kalong', -8.61, 119.80, .7],
  ['Templo Uluwatu', -8.829, 115.085, .4], ['Padang Padang', -8.811, 115.104, .2], ['Bingin', -8.805, 115.113, .1], ['Nyang Nyang', -8.842, 115.10, .2], ['Jimbaran', -8.79, 115.163, .8],
  ['Opera House', -33.857, 151.215, .3], ['Manly', -33.797, 151.287, .5], ['Bondi', -33.891, 151.277, .5], ['Coogee', -33.920, 151.258, .5], ['Taronga Zoo', -33.843, 151.241, .2]
];

function leerEstiloMapa() { try { return localStorage.getItem('mapa') === 'ilustrado'; } catch { return false; } }
let vistaMapa = null, puntoElegido = null, mapaIlustrado = leerEstiloMapa();

function construirRuta(viaje) {
  const puntos = new Map(), tramos = [], sinUbicacion = new Set();
  let anterior = null, orden = 0;
  const punto = nombre => {
    const k = claveLugar(nombre);
    if (!puntos.has(k)) {
      const t = viaje.tramos.find(x => x.esEstadia && claveLugar(x.lugar) === k);
      const propias = t?.coordenadas?.match(/-?\d+(\.\d+)?/g)?.map(Number);
      const ll = propias?.length === 2 ? propias : LUGARES[k];
      if (!ll) { sinUbicacion.add(nombre); return null; }
      puntos.set(k, { k, nombre: nombre.trim(), x: ll[1] < 0 ? ll[1] + 360 : ll[1], y: -ll[0], estadia: null, numero: 0 });
    }
    return puntos.get(k);
  };
  const unir = (p, modo) => {
    if (p && anterior && p !== anterior) tramos.push({ a: anterior, b: p, avion: /avi/i.test(modo) });
    if (p) anterior = p;
  };
  viaje.tramos.forEach((t, i) => {
    if (t.esEstadia) {
      const p = punto(t.lugar);
      unir(p, '');
      if (p && p.estadia === null) { p.estadia = i; p.numero = ++orden; p.nombre = t.lugar; }
    } else {
      const [de, a] = t.lugar.split(/\s[-–→]\s/);
      unir(punto(de), '');
      unir(punto(a), t.traslado);
    }
  });
  return { puntos: [...puntos.values()], tramos, sinUbicacion: [...sinUbicacion] };
}

function htmlMapa() {
  return `<div class="mapa${mapaIlustrado ? ' ilustrado' : ''}" id="mapa">
      <svg id="mapa-svg" role="img" aria-label="Mapa del recorrido"><path class="tierra" d="${TIERRA}"/><g id="mapa-sat"></g><g id="mapa-rotulos"></g><g id="mapa-lineas"></g><g id="mapa-puntos"></g></svg>
      <div class="mapa-zoom"><button data-mapa="mas" aria-label="Acercar">+</button><button data-mapa="menos" aria-label="Alejar">−</button></div>
      <button class="mapa-estilo" data-mapa="estilo">${mapaIlustrado ? 'Satélite' : 'Ilustrado'}</button>
      <div id="mapa-popup" hidden></div>
    </div>
    <div class="mapa-vistas"><button data-mapa="todo">Todo el viaje</button><button data-mapa="indonesia">Indonesia</button><button data-mapa="bali">Bali y Lombok</button></div>
    <p class="credito">Imágenes: <a href="https://s2maps.eu" target="_blank" rel="noopener noreferrer">Sentinel-2 cloudless</a> de EOX (datos Copernicus Sentinel 2020), CC BY-NC-SA 4.0. Lugares con ubicación aproximada.</p>`;
}

function iniciarMapa(viaje, info) {
  const caja = document.getElementById('mapa');
  if (!caja) return;
  const svgEl = caja.querySelector('svg'), popup = caja.querySelector('#mapa-popup');
  const ruta = construirRuta(viaje);
  const W = () => svgEl.clientWidth || 340, H = () => svgEl.clientHeight || 360;
  let grupos = [];

  const encuadrar = lista => {
    if (!lista.length) return;
    const xs = lista.map(p => p.x), ys = lista.map(p => p.y);
    const dx = Math.max(...xs) - Math.min(...xs), dy = Math.max(...ys) - Math.min(...ys);
    vistaMapa = { cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2,
      w: Math.max(dx * W() / (W() - 110), dy * W() / (H() - 120), 0.45) };
  };
  const limitar = () => {
    const v = vistaMapa;
    v.w = Math.min(300, Math.max(0.04, v.w));
    v.cx = Math.min(300, Math.max(105, v.cx));
    v.cy = Math.min(55, Math.max(-20, v.cy));
  };
  // coordenadas del mapa <-> píxeles de la pantalla
  const aPx = p => { const k = vistaMapa.w / W(); return { x: (p.x - vistaMapa.cx) / k + W() / 2, y: (p.y - vistaMapa.cy) / k + H() / 2 }; };
  const zoom = (factor, px = W() / 2, py = H() / 2) => {
    const v = vistaMapa, k = v.w / W(), x = v.cx + (px - W() / 2) * k, y = v.cy + (py - H() / 2) * k;
    const w = Math.min(300, Math.max(0.04, v.w * factor)), k2 = w / W();
    vistaMapa = { w, cx: x - (px - W() / 2) * k2, cy: y - (py - H() / 2) * k2 };
    dibujar();
  };

  const capa = caja.querySelector('#mapa-sat');
  const puestas = new Map();
  let espera;
  function satelite() {
    const v = vistaMapa, k = v.w / W(), alto = H() * k;
    const z = Math.max(2, Math.min(13, Math.round(Math.log2(180 / (256 * k)) + .4)));
    const quiero = new Map(); // clave -> [z, fila, columna sin recortar]
    for (let f = filaT(z, v.cy - alto / 2); f <= filaT(z, v.cy + alto / 2); f++) {
      for (let c = columna(z, v.cx - v.w / 2); c <= columna(z, v.cx + v.w / 2); c++) {
        if (f < 0 || f >= 2 ** z) continue;
        const clave = claveTesela(z, f, c);
        if (teselas.has(clave)) quiero.set(clave + '@' + c, [z, f, c]);
        else {
          pedirTesela(clave).then(ok => { if (ok && caja.isConnected) { clearTimeout(espera); espera = setTimeout(satelite, 60); } });
          // mientras tanto (o sin internet) se usa una imagen guardada menos detallada
          for (let a = z - 1; a >= 2; a--) {
            const d = 2 ** (z - a), fa = Math.floor(f / d), ca = Math.floor(c / d), ck = claveTesela(a, fa, ca);
            if (teselas.has(ck)) { quiero.set(ck + '@' + ca, [a, fa, ca]); break; }
            if (!navigator.onLine) pedirTesela(ck).then(ok => { if (ok && caja.isConnected) { clearTimeout(espera); espera = setTimeout(satelite, 60); } });
          }
        }
      }
    }
    for (const [id, el] of puestas) if (!quiero.has(id)) { el.remove(); puestas.delete(id); }
    for (const [id, [tz, f, c]] of [...quiero].sort((a, b) => a[1][0] - b[1][0])) {
      if (puestas.has(id)) continue;
      const s = lado(tz), el = document.createElementNS('http://www.w3.org/2000/svg', 'image');
      el.setAttribute('x', c * s - 180); el.setAttribute('y', f * s - 90);
      el.setAttribute('width', s * 1.003); el.setAttribute('height', s * 1.003);
      el.setAttribute('preserveAspectRatio', 'none'); el.setAttribute('href', teselas.get(id.split('@')[0]));
      el.dataset.z = tz;
      // las menos detalladas van debajo
      capa.insertBefore(el, [...capa.children].find(x => +x.dataset.z > tz) || null);
      puestas.set(id, el);
    }
    caja.classList.toggle('sat', puestas.size > 0);
  }

  function dibujar() {
    limitar();
    const v = vistaMapa, k = v.w / W(), alto = H() * k;
    svgEl.setAttribute('viewBox', `${v.cx - v.w / 2} ${v.cy - alto / 2} ${v.w} ${alto}`);

    satelite();
    caja.querySelector('#mapa-rotulos').innerHTML = ROTULOS.filter(r => v.w <= r[3] && v.w >= (r[4] || 0) && !ruta.puntos.some(p => {
      // no escribir encima de los puntos del viaje
      const dx = ((r[2] < 0 ? r[2] + 360 : r[2]) - p.x) / k, dy = (-r[1] - p.y) / k;
      return Math.abs(dx) < 55 && Math.abs(dy) < 17;
    })).map(([n, lat, lon]) => {
      const x = lon < 0 ? lon + 360 : lon;
      return `<text class="rotulo" transform="translate(${x} ${-lat}) scale(${k})" text-anchor="middle">${esc(n)}</text>`;
    }).join('');

    caja.querySelector('#mapa-lineas').innerHTML = ruta.tramos.map(({ a, b, avion }) => {
      if (!avion) return `<path class="via" d="M${a.x} ${a.y}L${b.x} ${b.y}"/>`;
      const cx = (a.x + b.x) / 2 - (b.y - a.y) * 0.16, cy = (a.y + b.y) / 2 + (b.x - a.x) * 0.16;
      return `<path class="via avion" d="M${a.x} ${a.y}Q${cx} ${cy} ${b.x} ${b.y}"/>`;
    }).join('');

    // agrupa los puntos que quedarían encimados
    grupos = [];
    for (const p of ruta.puntos.filter(p => p.estadia !== null || p.k === 'santiago')) {
      const q = aPx(p);
      const g = grupos.find(g => Math.hypot(g.px.x - q.x, g.px.y - q.y) < 25);
      g ? g.puntos.push(p) : grupos.push({ px: q, puntos: [p] });
    }
    const ocupado = grupos.map(g => ({ x1: g.px.x - 14, y1: g.px.y - 14, x2: g.px.x + 14, y2: g.px.y + 14 }));
    const cruza = r => r.x1 < 2 || r.x2 > W() - 2 || r.y1 < 2 || r.y2 > H() - 2 || ocupado.some(o => r.x1 < o.x2 && r.x2 > o.x1 && r.y1 < o.y2 && r.y2 > o.y1);
    const marcas = grupos.map(g => {
      const p = g.puntos[0], varios = g.puntos.length > 1;
      const nombre = varios ? `${g.puntos.length} destinos` : p.nombre;
      const ancho = nombre.length * 7 + 4;
      const lugares = [[17, 4, 'start'], [-17, 4, 'end'], [0, -20, 'middle'], [0, 27, 'middle']];
      let etiqueta = '';
      for (const [dx, dy, ancla] of lugares) {
        const x = g.px.x + dx - (ancla === 'end' ? ancho : ancla === 'middle' ? ancho / 2 : 0);
        const r = { x1: x, x2: x + ancho, y1: g.px.y + dy - 12, y2: g.px.y + dy + 3 };
        if (!cruza(r)) { ocupado.push(r); etiqueta = `<text x="${dx}" y="${dy}" text-anchor="${ancla}">${esc(nombre)}</text>`; break; }
      }
      const elegido = g.puntos.some(x => x.k === puntoElegido);
      return `<g class="punto${varios ? ' grupo' : ''}${elegido ? ' elegido' : ''}" transform="translate(${p.x} ${p.y}) scale(${k})">
        <circle r="${varios ? 14 : 12}"/><text class="num" y="4" text-anchor="middle">${varios ? g.puntos.length : p.numero || '✈'}</text>${etiqueta}</g>`;
    }).join('');
    const escalas = ruta.puntos.filter(p => p.estadia === null && p.k !== 'santiago')
      .map(p => `<circle class="escala" cx="${p.x}" cy="${p.y}" r="${4 * k}"><title>${esc(p.nombre)}</title></circle>`).join('');
    caja.querySelector('#mapa-puntos').innerHTML = escalas + marcas;
  }

  const cerrar = () => { puntoElegido = null; popup.hidden = true; };
  function mostrar(p) {
    puntoElegido = p.k;
    popup.innerHTML = `<button class="cerrar" data-mapa="cerrar" aria-label="Cerrar">✕</button>${info(p)}`;
    popup.hidden = false;
    popup.className = aPx(p).y > H() / 2 ? 'arriba' : '';
  }
  const irAlDetalle = p => { location.hash = p.estadia === null ? '#/itinerario' : '#/lugar/' + p.estadia; };

  function tocar(x, y) {
    const g = grupos.map(g => ({ g, d: Math.hypot(g.px.x - x, g.px.y - y) })).sort((a, b) => a.d - b.d)[0];
    if (!g || g.d > 26) { cerrar(); return dibujar(); }
    const lista = g.g.puntos;
    if (lista.length > 1) { cerrar(); encuadrar(lista); return dibujar(); }
    if (puntoElegido === lista[0].k) return irAlDetalle(lista[0]);
    mostrar(lista[0]);
    dibujar();
  }

  const dedos = new Map();
  let movido = 0;
  const pos = e => { const r = svgEl.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  svgEl.onpointerdown = e => {
    try { svgEl.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
    if (!dedos.size) movido = 0;
    dedos.set(e.pointerId, pos(e));
    if (dedos.size > 1) movido = 99;
  };
  svgEl.onpointermove = e => {
    const antes = dedos.get(e.pointerId);
    if (!antes) return;
    const ahora = pos(e), otro = [...dedos].find(([id]) => id !== e.pointerId)?.[1];
    dedos.set(e.pointerId, ahora);
    movido += Math.hypot(ahora.x - antes.x, ahora.y - antes.y);
    if (movido < 7) return;
    const k = vistaMapa.w / W();
    if (otro) {
      const d1 = Math.hypot(antes.x - otro.x, antes.y - otro.y), d2 = Math.hypot(ahora.x - otro.x, ahora.y - otro.y);
      vistaMapa.cx -= (ahora.x - antes.x) / 2 * k;
      vistaMapa.cy -= (ahora.y - antes.y) / 2 * k;
      if (d1 > 0 && d2 > 0) zoom(d1 / d2, (ahora.x + otro.x) / 2, (ahora.y + otro.y) / 2);
    } else {
      vistaMapa.cx -= (ahora.x - antes.x) * k;
      vistaMapa.cy -= (ahora.y - antes.y) * k;
      dibujar();
    }
  };
  svgEl.onpointerup = e => {
    if (!dedos.delete(e.pointerId)) return;
    if (!dedos.size && movido < 7) { const p = pos(e); tocar(p.x, p.y); }
  };
  svgEl.onpointercancel = e => dedos.delete(e.pointerId);
  svgEl.onwheel = e => { e.preventDefault(); const p = pos(e); zoom(e.deltaY > 0 ? 1.2 : 1 / 1.2, p.x, p.y); };

  caja.parentElement.addEventListener('click', e => {
    const a = e.target.closest('[data-mapa]')?.dataset.mapa;
    if (!a) return;
    if (a === 'mas') zoom(1 / 1.7);
    else if (a === 'menos') zoom(1.7);
    else if (a === 'estilo') { mapaIlustrado = caja.classList.toggle('ilustrado'); e.target.textContent = mapaIlustrado ? 'Satélite' : 'Ilustrado'; try { localStorage.setItem('mapa', mapaIlustrado ? 'ilustrado' : 'satelite'); } catch { /* sin espacio */ } }
    else if (a === 'cerca') { const p = ruta.puntos.find(x => x.k === puntoElegido); cerrar(); vistaMapa = { cx: p.x, cy: p.y, w: p.k === 'yate' ? .6 : .2 }; dibujar(); }
    else if (a === 'cerrar') { cerrar(); dibujar(); }
    else if (a === 'detalle') irAlDetalle(ruta.puntos.find(p => p.k === puntoElegido));
    else { cerrar(); const [x1, x2] = { todo: [0, 360], indonesia: [100, 130], bali: [114, 117] }[a];
      encuadrar(ruta.puntos.filter(p => p.x > x1 && p.x < x2)); dibujar(); }
  });

  if (!vistaMapa) encuadrar(ruta.puntos);
  if (!vistaMapa) vistaMapa = { cx: 200, cy: 20, w: 240 };
  dibujar();
  const previo = ruta.puntos.find(p => p.k === puntoElegido);
  if (previo) mostrar(previo);
}

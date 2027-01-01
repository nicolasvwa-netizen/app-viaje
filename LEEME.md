# App Luna de Miel: instalación (una sola vez, idealmente desde un computador)

Esta carpeta NO contiene datos personales. Los carnets, pasaportes y pasajes se quedan en tu Google Drive;
el teléfono los descarga usando una clave privada. Nunca subas esos archivos a GitHub.

## 1. Publicar la app en GitHub
1. En github.com: **New repository**, nombre `luna-de-miel`, **Public**, **Create**.
2. **uploading an existing file** (o **Add file > Upload files**), arrastra TODOS los archivos de esta carpeta y **Commit changes**.
3. **Settings > Pages**. En *Source* elige **Deploy from a branch**, rama **main**, carpeta **/(root)**, **Save**.
4. En un par de minutos aparece la dirección: `https://TU-USUARIO.github.io/luna-de-miel/`

## 2. Crear el conector con la planilla (con la cuenta dueña de la planilla)
1. Abre la planilla y entra a **Extensiones > Apps Script**.
2. Borra lo que haya, pega todo el contenido de `Codigo.gs` y guarda.
3. Arriba elige la función **configurar** y presiona **Ejecutar**. Autoriza los permisos.
   Si dice "Google no ha verificado esta app": **Configuración avanzada > Ir a (nombre del proyecto)**. Es tu propio código.
4. Copia la **clave privada** que aparece en el registro de ejecución.
5. **Implementar > Nueva implementación > Aplicación web**.
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario** (igual se exige la clave)
6. Copia la dirección que termina en `/exec`.

## 3. Instalar en los celulares
**Primero instala y después conecta** (en iPhone la app instalada guarda sus datos aparte de Safari).

- **iPhone:** abre la dirección de GitHub en Safari > Compartir > **Agregar a pantalla de inicio**.
- **Android:** ábrela en Chrome > menú ⋮ > **Instalar app**.

Abre la app desde el ícono, pega la dirección `/exec` y la clave, y espera el mensaje **"Todo guardado"**.

**Antes de viajar:** pon el teléfono en modo avión, abre la app y revisa que se vean los documentos.

## Cómo se actualiza
- Cambia la planilla, o agrega PDF/fotos a la carpeta del viaje en Drive. La app se actualiza sola al abrirla, al volver a ella
  y cada 5 minutos mientras está abierta, si hay internet (también está el botón **Actualizar**).
- No cambies los títulos de las columnas del Itinerario ("Donde estaremos", "Fecha", "Qué hacer", etc.).
- Las pestañas de cada destino deben llamarse igual que en "Donde estaremos". Sus textos e imágenes aparecen en el destino.
- La pestaña **Alojamientos** alimenta el mapa, el detalle y la tabla. La columna *Destino* debe coincidir con "Donde estaremos".
  Puedes agregar columnas (por ejemplo "N° de reserva" o "Teléfono") y aparecen solas.
- El programa del yate está en la pestaña **Programa Yate** (`Día | Hora | Actividad`). Para otro destino, crea `Programa Nombre`.
- El mapa satelital se guarda en el teléfono en la primera descarga (con wifi, idealmente). Lo que no alcances a ver
  con internet se muestra con menos detalle sin conexión.
- Filas nuevas en la tabla **Datos** (por ejemplo "Nombre completo", "N° pasaporte", "Teléfono de emergencia") aparecen en **Nosotros**.
- Pestañas nuevas (por ejemplo "Seguro" o "Emergencias") también aparecen en **Nosotros**.

## Seguridad
- La clave es como la llave de sus documentos: no la compartan. Tengan bloqueo de pantalla en el teléfono.
- Si se pierde un teléfono o se filtra la clave: en Apps Script ejecuta **cambiarClave** y escríbela en el otro teléfono
  (en la app aparecerá el botón **Escribir la clave nueva**). Borrar el teléfono perdido se hace desde Buscar mi iPhone / Android.

## Si cambias el código de la app
En `sw.js` sube el número de `VERSION` (por ejemplo `luna-v2` a `luna-v3`) (y así sucesivamente) para que los teléfonos descarguen la versión nueva.

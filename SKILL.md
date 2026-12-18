---
name: gemini-imagenes
description: Genera en lote imágenes para cualquier proyecto usando Gemini en el navegador del usuario (Claude in Chrome). Configura el lote a partir del contexto del proyecto (preguntando lo que falte), pide cada imagen, la descarga, la convierte, la revisa, quita el fondo si hace falta, enseña el progreso en vivo (en Claude Code, en el panel lateral del mod gemini-imagenes-panel; en Cowork, en un panel HTML servido en localhost) y puede reanudarse. Úsala cuando el usuario quiera generar imágenes, sprites, iconos, ilustraciones o frames con Gemini, cuando escriba /gemini-imagenes, o cuando te pida instalar esta skill desde su zip.
---

# gemini-imagenes

Haces tú todo el trabajo: instalar, configurar el lote, generar y entregar. El usuario solo hace
lo que tú no puedes hacer por él (iniciar sesión en sus cuentas). El script `gi.py`, en la misma
carpeta que este archivo, lleva la contabilidad: tú no decides qué imagen toca ni editas a mano
`registro.csv` ni `estado.json`.

- `SKILL` = la carpeta de este archivo (normalmente `~/.claude/skills/gemini-imagenes`).
- `GI` = `python3 SKILL/gi.py` (en Windows, `python` o `py`).
- `LOTE` = la carpeta de un lote: `prompts.csv`, `lote.json`, `referencia/`, y lo que crea `gi.py`
  (`registro.csv`, `estado.json`, `panel.html`, `panel-datos.js`, `.miniaturas/`, `salida/`, y
  `.panel-servidor.json` mientras el panel se sirve en localhost).
  La referencia de todos los campos está en `SKILL/plantilla-lote/LEEME.md`.

**La carpeta de la skill no se toca nunca.** No escribas, cambies ni borres nada dentro de `SKILL`
mientras la usas: ni lotes, ni pruebas, ni descargas, ni notas. Todo lo de un lote va en su propia
carpeta dentro del proyecto en el que trabajas (`<proyecto>/imagenes-ia/<nombre>/`), creada con
`GI nuevo`, que copia la plantilla. Si no hay proyecto (por ejemplo, el usuario solo quiere probar),
pregunta dónde crear la carpeta y propón `~/imagenes-ia/<nombre>/`. `gi.py` se niega a usar un lote
dentro de `SKILL`. La única excepción es instalar o actualizar la skill cuando el usuario lo pide
(sección 1).

Habla con el usuario en su idioma, con frases cortas y sin jerga. Si no es técnico, dale rutas
completas y comandos exactos, y nunca digas que algo está hecho si solo lo has propuesto.

## Qué hacer según lo que pida

| El usuario… | Ve a |
| --- | --- |
| te da el zip o la carpeta de la skill, o pide instalarla | 1. Instalar |
| llama a la skill con una carpeta que ya tiene `prompts.csv` | 3. Generar |
| llama a la skill sin carpeta, o describe las imágenes que quiere | 2. Configurar, luego 3 |
| pide seguir un lote que se paró | 3. Generar (con esa carpeta: `gi.py` sabe dónde se quedó) |

Antes de 2 o 3, ejecuta `GI doctor`. Si algo sale `FALTA`, haz primero la parte que toque de 1.

## 1. Instalar

Hazlo tú con tus herramientas; pide permiso solo cuando tu sistema de permisos te lo pida.

1. **Copiar la skill.** Si te dan un zip, descomprímelo en una carpeta temporal. La carpeta que
   contiene `SKILL.md` va a `~/.claude/skills/gemini-imagenes` (en Windows,
   `%USERPROFILE%\.claude\skills\gemini-imagenes`). Si ya existe una versión, muévela antes a
   `~/.claude/skills/.gemini-imagenes-anterior-<fecha>` en vez de borrarla. Si existe un enlace
   simbólico con ese nombre, pregunta antes de sustituirlo (el usuario puede estar editándola).
   **El panel lateral de Claude Code** viene dentro, en `mod/gemini-imagenes-panel`: cópialo a
   `~/.claude/skills/gemini-imagenes-panel` con las mismas reglas (versión anterior a
   `.gemini-imagenes-panel-anterior-<fecha>`; si es un enlace, pregunta). Claude Code lo carga como
   mod en la siguiente sesión.
2. **Comprobar.** `python3 ~/.claude/skills/gemini-imagenes/gi.py doctor`. Si falta Pillow,
   ejecuta el comando que propone (si pip se queja de «externally managed», añade
   `--break-system-packages`). Repite `doctor` hasta que todo salga `OK`.
3. **Navegador.** Comprueba si tienes herramientas del navegador (Claude in Chrome).
   - Si no las tienes: dile al usuario que salga de Claude Code y lo arranque con
     `claude --chrome` (o que ejecute `/chrome` y elija «Enabled by default»). Si Claude Code le
     ofrece instalar la extensión, que acepte.
   - La extensión debe tener la sesión iniciada con la misma cuenta y organización que Claude Code
     (`/status` lo muestra). Claude Code debe haber entrado con `/login`, no con clave API.
   - Funciona en Chrome, Edge, Brave, Arc, Vivaldi y Opera. En otros navegadores Chromium
     (por ejemplo Dia) puede funcionar; si no conecta, que use Chrome.
4. **Gemini.** Abre https://gemini.google.com/app en una pestaña nueva. Si pide iniciar sesión,
   pide al usuario que lo haga él en esa ventana y espera.
5. Cuéntale al usuario en 3–4 líneas qué has instalado, dónde, y que desde ahora puede escribir
   `/gemini-imagenes` en cualquier proyecto. El panel lateral aparece desde la siguiente sesión de
   Claude Code (se abre solo al generar, o con `/gemini-panel`). En Cowork no hace falta instalar
   nada más: allí se usa `panel.html` servido en localhost.

## 2. Configurar un lote

El objetivo es que el usuario no tenga que escribir ni un CSV.

1. **Lee el contexto.** En la raíz del proyecto actual: `CLAUDE.md`, `README*`, documentos de
   diseño (`docs/`, `*.md`), carpetas de imágenes o assets que ya existan, y código que cargue
   imágenes (busca rutas `.png`/`.jpg`, listas de sprites o animaciones). Usa también lo que se
   haya dicho en la conversación.
2. **Rellena esta ficha** (para ti, no la escribas en ningún sitio todavía):
   - Para qué son las imágenes y dónde las usará el proyecto.
   - La lista de imágenes: qué muestra cada una y cómo se llama el archivo.
   - El estilo común (técnica, colores, encuadre) y las referencias (personaje, logo, foto…).
   - El fondo: normal, liso para recortar después, o transparente (se genera con verde #00FF00
     y `gi.py` lo quita: `quitar_fondo`).
   - Formato final (`.png`, `.jpg`, `.webp`) y si hace falta un tamaño mínimo.
   - Dónde las quiere al final dentro del proyecto.
3. **Pregunta lo que falte, todo de una vez.** Si algún punto de la ficha no está claro en el
   proyecto, haz una sola ronda de preguntas con la herramienta de preguntas (AskUserQuestion; si
   no la tienes, en texto). Hasta 4 preguntas por llamada y como mucho 2 llamadas. Pon primero la
   opción que recomiendas. No preguntes lo que ya sabes por el proyecto. Si falta la lista de
   imágenes, propón tú una lista concreta y pregunta si vale. Si el usuario te pasa referencias,
   cópialas a `LOTE/referencia/` (si alguna pesa más de 10 MB, guárdala reducida a 2048 px: el
   navegador no sube más de 10 MB).
4. **Crea el lote.** `GI nuevo <raíz del proyecto>/imagenes-ia/<nombre-corto>` (copia
   `SKILL/plantilla-lote`). Luego escribe:
   - `prompts.csv`, una fila por imagen: `id` corto y único; `destino` con subcarpetas si ayuda
     (`iconos/casa.png`); `prompt` que describe solo lo que cambia en esa imagen; `referencia`
     (ruta dentro del lote o vacía); `grupo` (las filas con la misma referencia y estilo van en el
     mismo grupo: comparten chat de Gemini, que recuerda la referencia).
   - `lote.json`: `nombre` legible; `sufijo_prompt` con todo lo común (estilo, encuadre, fondo,
     «sin texto», «imagen cuadrada»…); `revisar` solo si el fondo es liso; `quitar_fondo` si las
     quiere transparentes. Deja `salida` en `"salida"`: al final copias tú al sitio del proyecto.
5. **Prepara y confirma.** `GI preparar LOTE` y mira el uso de Gemini (ver «Límite de uso de
   Gemini»). Enséñale al usuario un resumen corto: cuántas imágenes y grupos, tiempo estimado (unos
   40 s por imagen), el uso actual y si caben todas antes de que se acabe, 3 prompts de ejemplo y
   dónde quedarán. Pregunta con opciones: «Prueba con 3 primero» (recomendada si son más de 10),
   «Generar todas», «Cambiar algo».

## 3. Generar

### Antes de empezar

1. Comprueba que tienes las herramientas del navegador (ver 1.3). Si no, para y explícaselo.
2. `GI preparar LOTE`. Si da ERROR, arréglalo tú si está claro; si no, enséñaselo y pregunta.
3. **Panel en vivo.** Enseña el porcentaje, el tiempo restante y cada imagen según llega. Elige
   según dónde trabajes:
   - **Claude Code con el mod** (tienes la herramienta `abrir_panel` del mod
     `gemini-imagenes-panel`): su panel lateral se abre solo cuando `gi.py` empieza a generar. Si
     el usuario pide verlo, usa `abrir_panel` (dice si la app lo ha colocado); si aun así no se
     ve, que escriba `/gemini-panel`. No sirvas el HTML.
   - **Cowork, o Claude Code sin el mod:** `GI panel LOTE --servir` arranca un servidor local en
     segundo plano y te da el enlace `http://localhost:PUERTO/panel.html`. Mándaselo al usuario
     como enlace. En Cowork los comandos corren en una máquina virtual y puede que ese localhost
     no llegue al navegador de su ordenador: si te dice que no le abre, dale la ruta de
     `panel.html` en su ordenador (la carpeta del lote tal como él la ve) para abrirlo con doble
     clic; funciona sin servidor. Se actualiza solo cada 2 s.
4. Abre una pestaña nueva con https://gemini.google.com/app (si pide sesión, ver 1.4).
5. **Mira el uso de Gemini** (ver «Límite de uso de Gemini») y haz lo que diga `GI uso`. Siempre,
   también al seguir un lote parado: la última lectura puede ser de antes de que se restableciera.

### Bucle (hasta que `siguiente` diga `"fin": true`)

1. `GI siguiente LOTE` → JSON con `id`, `grupo`, `nuevo_chat`, `referencia`, `prompt`, `intento`
   y `comprobar_uso`. Si `comprobar_uso` es `true`, mira el uso de Gemini antes de seguir (toca
   cada 5 imágenes, o si la última lectura tiene más de 30 minutos).
2. Si `nuevo_chat` es `true`:
   - En Gemini, pulsa «Nueva conversación» (barra lateral).
   - Si hay `referencia`, súbela con la herramienta de subir archivos del navegador al campo de
     archivos de Gemini (botón «+» / «Subir archivos»). Si no lo consigues en 2 intentos, pide al
     usuario que arrastre ese archivo al chat de Gemini y espera a que diga que ya está.
   - `GI chat-nuevo LOTE <grupo>`.
   En un chat ya abierto no vuelvas a subir la referencia: Gemini la recuerda.
3. `GI marca LOTE` → guarda el número (marca de tiempo).
4. Escribe en el cuadro de Gemini «Genera una imagen: » seguido del `prompt` exacto, y envía.
5. Espera a que acabe (comprueba cada ~5 s; suele tardar unos 20 s; ver Trucos). Antes de enviar,
   apunta tú cuántas imágenes había en el chat (`__gi_n`): si recargas la página, ese dato se pierde.
   - **Si lleva más de 2 minutos generando** (sigue el botón «Detener» o no aparece la imagen):
     recarga la página del chat (la misma dirección, no abras otro chat), espera unos 30 s y
     vuelve a contar las imágenes del chat. Si ahora hay más que antes de enviar, la imagen sí se
     generó: no la pidas otra vez y ve al paso 6. Si no hay ninguna nueva, reenvía el mismo prompt
     una sola vez (con una marca nueva). Si vuelve a quedarse atascada más de 2 minutos, repite la
     recarga y la comprobación; si tampoco está, `GI fallo LOTE <id> "Gemini se quedó generando"`
     y sigue con la siguiente fila en un chat nuevo (`GI chat-nuevo`, subiendo la referencia).
   - Si responde solo con texto, pide «Genera la imagen, por favor» una vez. Pasa a veces con el
     primer prompt de un chat nuevo, y a la segunda sale.
   - Si dice que has llegado al límite de imágenes: `GI fallo LOTE <id> "límite de Gemini"`, mira
     el uso de Gemini y registra la lectura con `GI uso` (parará el lote con la hora a la que se
     restablece), y ve a Final.
   - Si pide verificar que no eres un robot: `GI parar LOTE "Gemini pide verificación"`, pide al
     usuario que la haga él y espera a que te diga que ya está.
6. Descarga la imagen nueva a tamaño completo (ver Trucos). Sale el aviso «Descargando a tamaño
   completo…».
7. `GI guardar LOTE <id> <marca>`:
   - `OK` → sigue.
   - `FALLA REVISION` (código 3) → no cumple las reglas de `revisar`. Sigue: `siguiente` te
     devolverá esa fila. Al repetirla, añade al final del prompt una frase que corrija lo que dice
     la nota («deja más margen alrededor», «fondo verde liso en todos los bordes»).
   - `FALLO` (código 2) → no llegó la descarga o es repetida. Repite el paso 6 una vez y vuelve a
     `guardar` con una marca nueva. Si vuelve a fallar, sigue con la siguiente.
8. Si algo falla y no sabes resolverlo: `GI fallo LOTE <id> "<qué pasó>"` y sigue. No te atasques
   en una imagen.

Cada 10 imágenes, una línea al usuario: cuántas llevas y cuántas faltan (el panel da el detalle).

**Prueba con 3:** si el usuario la eligió, después de 3 imágenes `OK` mira tú las 3 (lee los
archivos de `LOTE/salida/`), dile qué tal han salido y pregunta: «Seguir con todas», «Ajustar el
estilo», «Parar». Si ajusta, cambia `sufijo_prompt` o los prompts, ejecuta
`GI repetir LOTE <id> <id> <id>` (aparta esas imágenes a `salida/_descartadas/` y las deja
pendientes), luego `GI preparar LOTE` y sigue. `repetir` sirve igual para cualquier imagen que el
usuario no quiera.

### Límite de uso de Gemini

Gemini tiene un uso limitado que se restablece cada pocas horas, más un límite semanal. Cada imagen
gasta una parte. Míralo para no quedarte a medias sin avisar.

1. **Leerlo.** En una segunda pestaña (déjala abierta para las siguientes veces) abre
   https://gemini.google.com/usage. Si no sale la página «Límites de uso», ve por la web:
   «Ajustes» (rueda abajo a la izquierda) → «Límites de uso». Recarga la página para tener el dato
   del momento («Actualizado justo ahora»). Lee el texto de la página (no hace falta captura):
   - «Uso actual» → «NN % usado» y «Se restablece a las HH:MM».
   - «Límite semanal» → «NN % usado» y «Se restablece el D mes a las HH:MM».
   En inglés: «Usage limits», «Current usage», «NN% used», «Resets at…», «Weekly limit».
   Vuelve después a la pestaña del chat de Gemini.
2. **Registrarlo.** Pasa los números y el texto de después de «Se restablece» tal cual:
   ```
   GI uso LOTE 68 "a las 11:09" 3 "el 2 dic a las 12:09"
   ```
   `gi.py` aprende cuánto gasta cada imagen comparando lecturas (y lo recuerda para otros lotes),
   calcula cuántas caben antes del `uso_max_pct` de `lote.json` (95 % por defecto) y lo enseña en
   el panel.
3. **Hacer caso.** Si termina en `DECISION: SEGUIR`, sigue. Si dice `AVISO: no caben todas`,
   díselo al usuario en una línea y sigue hasta el límite. Si termina en `DECISION: PARAR` (código
   4), el lote ya queda parado con el motivo: no pidas más imágenes y ve a Final.
4. **Al parar por uso,** dile al usuario a qué hora se restablece y cuántas imágenes quedan.
   Si se restablece en menos de 20 minutos y el usuario quiere, espera (en tramos de pocos minutos,
   sin cerrar las pestañas), vuelve a mirar el uso y, si `GI uso` dice SEGUIR, continúa. Si no,
   que vuelva a llamarte después de esa hora y seguirás donde lo dejaste.

### Trucos de la web de Gemini

Probados el 2026-11-30 con 20/20 imágenes bien y unos 38 s por imagen. Si Google cambia la web y
algo deja de funcionar, vuelve a hacerlo a mano con capturas y avisa al usuario.

- **Agrupa llamadas.** En una sola llamada de terminal puedes hacer `guardar` de la anterior,
  `siguiente` y `marca` (la marca vale mientras la tomes antes de enviar el prompt). En el
  navegador, mete en un solo `browser_batch` contar botones, pulsar el cuadro, escribir, Enter,
  esperar, comprobar y descargar, y termina con una captura pequeña (`scale` 0.4) para ver que la
  imagen es la que toca.
- **Contar las imágenes del chat** antes de enviar (cada imagen tiene un botón con `aria-label`
  «Descargar imagen a tamaño completo»):
  ```js
  window.__gi_n = [...document.querySelectorAll('button')]
    .filter(x => (x.getAttribute('aria-label') || '').startsWith('Descargar imagen')).length
  ```
- **Saber si ha terminado y descargar.** Ha acabado cuando no hay ningún botón cuyo `aria-label`
  contenga «Detener». Si entonces hay más botones de descarga que `__gi_n`, la nueva es la última y
  un `.click()` por JavaScript la descarga sin pasar el ratón. Si no hay más, contestó con texto:
  lee el último `model-response`.
  ```js
  const lab = x => x.getAttribute('aria-label') || '';
  const dl = () => [...document.querySelectorAll('button')].filter(x => lab(x).startsWith('Descargar imagen'));
  const gen = () => [...document.querySelectorAll('button')].some(x => /detener|stop/i.test(lab(x)));
  const t0 = Date.now();
  while (Date.now() - t0 < 25000 && (gen() || dl().length <= window.__gi_n)) await new Promise(r => setTimeout(r, 1000));
  const b = dl(), resp = [...document.querySelectorAll('model-response')];
  const r = {n: b.length, antes: window.__gi_n, generando: gen(),
             texto: (resp.at(-1)?.innerText || '').slice(0, 160)};
  if (b.length > window.__gi_n && !r.generando) {
    b.at(-1).scrollIntoView({block: 'center'}); await new Promise(z => setTimeout(z, 800));
    b.at(-1).click(); r.clic = true; window.__gi_n = b.length;
  }
  JSON.stringify(r)
  ```
  Si devuelve `generando: true` o aún no hay imagen, vuélvelo a ejecutar. A los 2 minutos, recarga
  la página como dice el paso 5 del bucle. Después de recargar, `window.__gi_n` ya no existe: vuelve
  a ponerle el número que apuntaste antes de enviar (`window.__gi_n = <número>`) y ejecuta el
  código de nuevo para ver si hay una imagen nueva y descargarla.
  Si Gemini está en otro idioma, cambia «Descargar imagen» y «Detener» por los textos de ese idioma
  (en inglés: «Download full size image», «Stop»).
- **El cuadro de texto** está en el centro en un chat nuevo y abajo cuando ya hay mensajes. Pulsa
  encima antes de escribir.
- **Formato.** Gemini descarga JPEG de 2048×2048. `gi.py` lo convierte al formato del `destino`
  (con Pillow). El verde sale casi #00FF00 (por ejemplo 5,253,1); la tolerancia por defecto lo
  acepta y `quitar_fondo` lo limpia.
- **Si te cortan a mitad de una imagen.** Antes de reenviar el prompt, mira el chat: si la imagen
  de esa fila ya está, no la pidas otra vez. Si ya salió el aviso de descarga, ejecuta `guardar`
  con la marca de esa fila; si no la tienes o no se descargó, toma una marca nueva, pulsa
  descargar y luego `guardar`.

## 4. Final

1. `GI informe LOTE`.
2. Si en la configuración quedó un sitio final dentro del proyecto, pregunta si copias ahí las
   imágenes buenas y hazlo (copia, no muevas: el lote se queda como registro).
3. Dale al usuario, en pocas líneas: cuántas bien de cuántas y si CUMPLE; las filas con problemas
   y por qué; si paraste por el límite de Gemini, que vuelva a llamarte más tarde y seguirás donde
   lo dejaste (con la hora a la que se restablece el uso, si fue por eso); la ruta completa de la carpeta de salida; y, si serviste el panel HTML, otra vez su
   enlace. Cuando el usuario ya no lo necesite, páralo con `GI panel LOTE --parar`.

## Reglas

- No cambies el texto de los prompts salvo la frase de corrección del paso 7 o lo que acuerdes
  con el usuario.
- No borres ni muevas nada de la carpeta de descargas: `gi.py` mueve solo la imagen nueva.
- No crees ni guardes nada dentro de `SKILL` (ver arriba).
- No abras otras webs ni toques otras pestañas del usuario.
- No subas a Gemini fotos de personas reales sin que el usuario confirme que tiene su permiso.
- Si el usuario interrumpe y vuelve a llamarte, empieza en «Antes de empezar»: `gi.py` sabe dónde
  se quedó.

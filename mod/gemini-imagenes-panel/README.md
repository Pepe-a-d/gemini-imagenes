# gemini-imagenes-panel

Mod de Claude Code que enseña, en un panel lateral, el progreso en vivo de la skill
`gemini-imagenes`: porcentaje del lote, imágenes listas y pendientes, tiempo por imagen, tiempo
restante, el uso de Gemini (cuánto queda, cuándo se restablece y cuántas imágenes caben), la
imagen que se está generando (con su prompt y un reloj) y la vista previa de cada imagen
descargada. Estilo sobrio, en escala de grises, que se lee igual en tema claro y oscuro.

## Instalar

Copia (o enlaza) esta carpeta en `~/.claude/skills/gemini-imagenes-panel`. Claude Code la carga
como mod en la siguiente sesión. Si instalas la skill desde su zip, Claude lo hace por ti.

## Usar

- Se abre solo cuando Claude ejecuta `gi.py` para generar un lote.
- `/gemini-panel` lo abre a mano; `/gemini-panel <carpeta del lote>` enseña ese lote.
- Claude tiene la herramienta `abrir_panel` para abrirlo cuando se lo pidas.
- Si lo cierras, no vuelve a abrirse solo en esa sesión.

Fuera de Claude Code (por ejemplo en Cowork) la skill usa en su lugar `panel.html`, que Claude
sirve en localhost con `gi.py panel <lote> --servir`.

Lee cada 2 segundos `estado.json`, `registro.csv`, `prompts.csv`, `lote.json` y `.miniaturas/` del
lote; no escribe nada en él. Recuerda los últimos lotes entre sesiones.

## Límites

- En la app de escritorio las miniaturas van dentro de un SVG y el dibujo entero tiene que pesar
  poco: `gi.py` las hace en WebP de 176 px (~3 KB) y el panel enseña como mucho unas 30.
- Un panel que el mod abre por su cuenta solo se coloca si la ventana es ancha; si no se ve,
  escribe `/gemini-panel`.
- En el terminal no hay vistas previas: cada imagen sale como una marca de texto.

## Desarrollo

`claude plugin validate .` desde esta carpeta.

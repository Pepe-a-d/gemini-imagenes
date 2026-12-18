# Lote de gemini-imagenes

Lo normal es que Claude cree y rellene este lote por ti con `/gemini-imagenes`. Esta hoja explica
cada archivo por si quieres tocar algo a mano.

## prompts.csv — una fila por imagen

| Columna | Qué poner | Ejemplo |
| --- | --- | --- |
| `id` | Nombre corto y único | `casa` |
| `destino` | Ruta del archivo dentro de `salida/`. La extensión decide el formato final | `iconos/casa.png` |
| `prompt` | Lo que muestra esta imagen (lo común va en `sufijo_prompt`) | `Una casa pequeña con tejado rojo.` |
| `referencia` | Imagen que Gemini debe imitar, dentro de este lote, o vacío | `referencia/estilo.png` |
| `grupo` | Las filas del mismo grupo se piden en el mismo chat de Gemini | `iconos` |

## lote.json — ajustes

| Campo | Para qué sirve | Por defecto |
| --- | --- | --- |
| `nombre` | Título que sale en el panel | nombre de la carpeta |
| `salida` | Carpeta donde se guardan las imágenes buenas | `salida` |
| `descargas` | Carpeta donde el navegador descarga | `~/Downloads` |
| `max_por_chat` | Imágenes por chat de Gemini antes de abrir uno nuevo | `10` |
| `max_intentos` | Intentos por imagen antes de rendirse con ella | `3` |
| `espera_descarga_s` | Segundos que espera a que llegue la descarga | `90` |
| `objetivo_ok` | Parte que debe salir bien para que el informe diga CUMPLE | `0.95` |
| `prefijo_prompt` / `sufijo_prompt` | Texto que se pone antes / después de cada prompt | vacío |
| `convertir_a_destino` | Convertir la descarga (JPEG) al formato del `destino` | `true` |
| `quitar_fondo` | Hacer el fondo transparente. Ejemplo: `{"color": "#00FF00", "tolerancia": 90, "borde_suave": 200}`. Pide en `sufijo_prompt` un fondo verde #00FF00 liso | `null` |
| `revisar` | Reglas de la revisión automática (abajo). `null` = no revisar | `null` |
| `uso_max_pct` | Uso de Gemini (%) a partir del cual Claude para el lote | `95` |
| `comprobar_uso_cada` | Cada cuántas imágenes Claude vuelve a mirar el uso de Gemini | `5` |

### revisar

| Regla | Qué comprueba | Ejemplo |
| --- | --- | --- |
| `min_lado_px` | Tamaño mínimo del lado corto | `512` |
| `fondo` | Color del fondo liso. Solo si se pide fondo liso | `"#00FF00"` |
| `tolerancia` | Cuánto puede apartarse el fondo de ese color | `60` |
| `margen_px` | Franja del borde que tiene que ser fondo | `8` |
| `min_borde_fondo` | Parte de esa franja que debe ser fondo | `0.97` |
| `min_dibujo` / `max_dibujo` | Parte del cuadro que ocupa el dibujo | `0.05` / `0.85` |

## Lo que crea gi.py (no lo toques)

`registro.csv` (resultado de cada imagen), `estado.json`, `panel.html` y `panel-datos.js` (el
panel en vivo en el navegador: ábrelo con doble clic o con el enlace localhost que te da Claude),
`.panel-servidor.json` (mientras ese enlace funciona), `.miniaturas/` (las vistas previas de los
paneles), y dentro de `salida/` las carpetas
`_descartadas/` (las que no pasaron la revisión) y `_originales/` (con fondo, si se quitó).

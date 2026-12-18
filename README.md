# gemini-imagenes

Una Skill de Claude Code que genera imágenes en lote con Gemini usando tu navegador. Sirve para
cualquier proyecto: sprites de un juego, iconos de una web, ilustraciones, frames de una animación…

Tú dices qué quieres. Claude lee tu proyecto, te pregunta lo que le falte, prepara la lista de
imágenes, las pide una a una en Gemini, las descarga, las convierte, las revisa (y si quieres les
quita el fondo). Si se corta, sigue donde se quedó.

> **Si eres Claude:** sigue la sección «1. Instalar» de `SKILL.md`.

## Instalar (lo hace Claude)

Abre Claude Code en cualquier carpeta y escríbele:

```
Instala la skill de https://github.com/Pepe-a-d/gemini-imagenes
```

Claude la descarga, la instala con su panel, pone lo que falte y te dice si tienes que hacer algo.

### A mano (macOS y Linux)

```bash
git clone https://github.com/Pepe-a-d/gemini-imagenes ~/.claude/skills/gemini-imagenes
ln -s ~/.claude/skills/gemini-imagenes/mod/gemini-imagenes-panel ~/.claude/skills/gemini-imagenes-panel
python3 ~/.claude/skills/gemini-imagenes/gi.py doctor
```

La segunda línea instala el panel lateral, que aparece en la siguiente sesión. La tercera comprueba
que no falte nada. Para actualizar:

```bash
git -C ~/.claude/skills/gemini-imagenes pull
```

Lo único que puede tocarte a ti:

- Iniciar sesión en Claude Code con `/login` (con tu cuenta de Claude, no con clave API).
- Tener la extensión **Claude** en el navegador (Chrome, Edge, Brave, Arc…) con la misma cuenta.
  Si no la tienes, Claude Code te ofrece instalarla.
- Arrancar Claude Code con `claude --chrome` para que pueda usar el navegador.
- Iniciar sesión en https://gemini.google.com en ese navegador.

## Usar

En la carpeta de tu proyecto:

```
claude --chrome
```

y dentro de Claude Code:

```
/gemini-imagenes
```

Cuéntale qué imágenes necesitas, o no digas nada y Claude lo deduce del proyecto. Te preguntará lo
que no sepa, creará la carpeta `imagenes-ia/<nombre>/` dentro de tu proyecto con todo configurado,
te enseñará un resumen y te propondrá una prueba con 3 imágenes antes de hacer el resto.

Para seguir un lote que se paró (por ejemplo por el límite de uso de Gemini):

```
/gemini-imagenes imagenes-ia/<nombre>
```

## El panel en vivo

Muestra el porcentaje, cuántas faltan, el tiempo por imagen y el restante, la imagen que se está
haciendo y una vista previa de cada imagen según llega. Hay dos versiones, y Claude usa la que toca:

- **En Claude Code:** un panel lateral dentro de la propia app. Es el mod `gemini-imagenes-panel`,
  que viene en la carpeta `mod/` y Claude instala junto con la skill. Aparece desde la siguiente
  sesión, se abre solo cuando Claude empieza a generar y también con `/gemini-panel`.
- **En Cowork (o en Claude Code sin el mod):** `panel.html`, una página que Claude te sirve en
  `http://localhost:…` y te manda como enlace. Si el enlace no te abre, Claude te da la ruta del
  archivo: `panel.html` también funciona abierto con doble clic, sin servidor ni internet.

## Qué hay en el repositorio

| Archivo | Para qué sirve |
| --- | --- |
| `SKILL.md` | Instrucciones para Claude: instalar, configurar, generar, entregar |
| `gi.py` | Lleva la cuenta del lote, procesa las descargas, hace las miniaturas y actualiza el panel |
| `panel.html` | El panel en vivo en el navegador (se copia a cada lote) |
| `mod/gemini-imagenes-panel/` | El panel en vivo dentro de Claude Code, un mod (su `README.md` lo explica) |
| `plantilla-lote/` | Lote vacío que Claude copia a tu proyecto. `LEEME.md` explica cada ajuste |

## La carpeta de la skill no se toca

La carpeta de la skill (`~/.claude/skills/gemini-imagenes`) es solo de lectura mientras la usas:
Claude copia la plantilla y guarda todo (prompts, referencias, imágenes, registro, panel) en la
carpeta del lote, dentro de tu proyecto. Así la skill queda siempre limpia y la puedes copiar a
otro ordenador tal cual.

## Límites

- Gemini tiene un uso limitado que se restablece cada pocas horas, y otro límite semanal. Claude
  lo mira antes de empezar y cada 5 imágenes (en «Límites de uso» de Gemini), calcula cuántas
  caben y lo enseña en el panel. Si no caben más, para, te dice a qué hora se restablece y sigue
  luego donde lo dejó.
- Si Google cambia la web de Gemini, puede que Claude tenga que hacer algún paso a mano.
- Mientras trabaja, no uses esa ventana del navegador ni muevas cosas de Descargas.
- Necesita Python 3.8 o mayor y Pillow (Claude lo instala si falta).

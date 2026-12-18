#!/usr/bin/env python3
"""gi.py - ayudante de la Skill gemini-imagenes (version 2).

Lleva la cuenta de un lote de imagenes que Claude Code genera en Gemini desde el
navegador. No habla con Gemini: eso lo hace Claude con las herramientas del
navegador. Este script crea lotes, dice que imagen toca, recoge la descarga, la
convierte, la revisa, apunta el resultado y hace miniaturas. El progreso en vivo
lo enseña el mod gemini-imagenes-panel de Claude Code, o panel.html en el navegador.

Uso:
  python3 gi.py doctor     [lote]          comprueba que todo esta instalado
  python3 gi.py nuevo      <carpeta>       crea un lote vacio copiando la plantilla
  python3 gi.py preparar   <lote>          valida el lote y crea registro y panel
  python3 gi.py panel      <lote> [--servir | --parar]
                                           (re)crea panel.html; --servir lo sirve en localhost
  python3 gi.py siguiente  <lote>          JSON con la siguiente imagen a generar
  python3 gi.py chat-nuevo <lote> <grupo>  avisa de que se abrio un chat nuevo
  python3 gi.py marca      <lote>          marca de tiempo antes de enviar el prompt
  python3 gi.py guardar    <lote> <id> <marca>   recoge la descarga y la procesa
  python3 gi.py fallo      <lote> <id> "motivo"  apunta un fallo de esa fila
  python3 gi.py repetir    <lote> <id> [<id>...] aparta esas imagenes y las deja pendientes
  python3 gi.py parar      <lote> "motivo"       apunta que se para el lote
  python3 gi.py uso        <lote> <pct> "<se restablece>" [<pct semanal> "<se restablece semanal>"]
                                           apunta el uso de Gemini y dice SEGUIR o PARAR
  python3 gi.py informe    <lote>          resumen y si cumple el estandar
"""

import csv
import hashlib
import json
import os
import shutil
import signal
import subprocess
import sys
import time
from datetime import datetime

VERSION = "2.0"
CARPETA_SKILL = os.path.dirname(os.path.abspath(__file__))
EXTENSIONES = (".png", ".jpg", ".jpeg", ".webp")
COLUMNAS_PROMPTS = ["id", "destino", "prompt", "referencia", "grupo"]
COLUMNAS_REGISTRO = ["id", "estado", "intentos", "archivo", "sha1", "fecha", "segundos", "nota"]

CONFIG_POR_DEFECTO = {
    "nombre": "",
    "salida": "salida",
    "descargas": "~/Downloads",
    "max_por_chat": 10,
    "max_intentos": 3,
    "espera_descarga_s": 90,
    "objetivo_ok": 0.95,
    "prefijo_prompt": "",
    "sufijo_prompt": "",
    "convertir_a_destino": True,
    "quitar_fondo": None,
    "revisar": None,
    "uso_max_pct": 95,
    "comprobar_uso_cada": 5,
}


# ---------------------------------------------------------------- utilidades

def salir(msg, codigo=1):
    print(msg)
    sys.exit(codigo)


def ahora():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def dentro_de_la_skill(ruta):
    """La carpeta de la skill no se toca: ningun lote puede estar dentro de ella."""
    real = os.path.realpath(ruta)
    skill = os.path.realpath(CARPETA_SKILL)
    return real == skill or real.startswith(skill + os.sep)


def ruta_lote(lote):
    lote = os.path.abspath(os.path.expanduser(lote))
    if not os.path.isdir(lote):
        salir(f"ERROR: no existe la carpeta del lote: {lote}")
    if dentro_de_la_skill(lote):
        salir(f"ERROR: {lote} esta dentro de la carpeta de la skill, que no se toca. "
              "Crea el lote en la carpeta del proyecto con: gi.py nuevo <proyecto>/imagenes-ia/<nombre>")
    return lote


def hay_pillow():
    try:
        import PIL  # noqa: F401
        return True
    except ImportError:
        return False


def leer_config(lote):
    ruta = os.path.join(lote, "lote.json")
    config = dict(CONFIG_POR_DEFECTO)
    if os.path.exists(ruta):
        with open(ruta, encoding="utf-8") as f:
            try:
                datos = json.load(f)
            except json.JSONDecodeError as e:
                salir(f"ERROR: lote.json no es un JSON valido: {e}")
        config.update({k: v for k, v in datos.items() if not k.startswith("_")})
    if not config.get("nombre"):
        config["nombre"] = os.path.basename(lote)
    return config


def leer_prompts(lote):
    ruta = os.path.join(lote, "prompts.csv")
    if not os.path.exists(ruta):
        salir(f"ERROR: falta {ruta}")
    with open(ruta, encoding="utf-8-sig", newline="") as f:
        lector = csv.DictReader(f)
        faltan = [c for c in ("id", "destino", "prompt") if c not in (lector.fieldnames or [])]
        if faltan:
            salir(f"ERROR: a prompts.csv le faltan columnas: {', '.join(faltan)}")
        filas = []
        for fila in lector:
            fila = {k: (fila.get(k) or "").strip() for k in COLUMNAS_PROMPTS}
            if not fila["id"]:
                continue
            if not fila["grupo"]:
                fila["grupo"] = "general"
            filas.append(fila)
    return filas


def leer_registro(lote):
    ruta = os.path.join(lote, "registro.csv")
    registro = {}
    if os.path.exists(ruta):
        with open(ruta, encoding="utf-8", newline="") as f:
            for fila in csv.DictReader(f):
                registro[fila["id"]] = {k: fila.get(k, "") or "" for k in COLUMNAS_REGISTRO}
    return registro


def escribir_registro(lote, registro, orden):
    ruta = os.path.join(lote, "registro.csv")
    tmp = ruta + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        escritor = csv.DictWriter(f, fieldnames=COLUMNAS_REGISTRO)
        escritor.writeheader()
        for id_ in orden:
            if id_ in registro:
                escritor.writerow({k: registro[id_].get(k, "") for k in COLUMNAS_REGISTRO})
    os.replace(tmp, ruta)


ESTADO_VACIO = {"grupo_actual": None, "en_chat": 0, "fase": "preparado", "motivo": "",
                "actual": None, "inicio": None, "actualizado": None, "eventos": []}


def leer_estado(lote):
    ruta = os.path.join(lote, "estado.json")
    estado = json.loads(json.dumps(ESTADO_VACIO))
    if os.path.exists(ruta):
        with open(ruta, encoding="utf-8") as f:
            try:
                estado.update(json.load(f))
            except json.JSONDecodeError:
                pass
    return estado


def escribir_estado(lote, estado):
    estado["actualizado"] = time.time()
    estado["eventos"] = estado.get("eventos", [])[-80:]
    tmp = os.path.join(lote, "estado.json.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(estado, f, ensure_ascii=False, indent=2)
    os.replace(tmp, os.path.join(lote, "estado.json"))


def evento(estado, texto, tipo="info"):
    estado.setdefault("eventos", []).append({"t": time.time(), "tipo": tipo, "texto": texto})


def sha1(ruta):
    h = hashlib.sha1()
    with open(ruta, "rb") as f:
        for bloque in iter(lambda: f.read(65536), b""):
            h.update(bloque)
    return h.hexdigest()


def prompt_completo(config, fila):
    partes = [config.get("prefijo_prompt", ""), fila["prompt"], config.get("sufijo_prompt", "")]
    return " ".join(p.strip() for p in partes if p and p.strip())


def ruta_referencia(lote, fila):
    if not fila["referencia"]:
        return None
    return os.path.abspath(os.path.join(lote, os.path.expanduser(fila["referencia"])))


def hex_a_rgb(color):
    color = color.lstrip("#")
    return tuple(int(color[i:i + 2], 16) for i in (0, 2, 4))


# ---------------------------------------------------------------- imagen

def revisar_imagen(ruta, reglas):
    """Devuelve (ok, nota). Comprueba tamano, fondo liso y que el dibujo no toque los bordes."""
    if not hay_pillow():
        return True, "sin revisar: falta Pillow"
    from PIL import Image
    try:
        img = Image.open(ruta).convert("RGB")
    except Exception as e:  # noqa: BLE001
        return False, f"no se puede abrir la imagen: {e}"

    ancho, alto = img.size
    min_lado = reglas.get("min_lado_px", 512)
    if min(ancho, alto) < min_lado:
        return False, f"imagen pequena: {ancho}x{alto} (minimo {min_lado} px)"
    if "fondo" not in reglas:
        return True, f"{ancho}x{alto}"

    fondo = hex_a_rgb(reglas.get("fondo", "#00FF00"))
    tol = reglas.get("tolerancia", 60)
    margen = reglas.get("margen_px", 8)

    escala = max(1, min(ancho, alto) // 256)
    peq = img.resize((max(1, ancho // escala), max(1, alto // escala)))
    pw, ph = peq.size
    px = peq.load()
    m = max(1, margen // escala)

    def es_fondo(c):
        return sum(abs(c[i] - fondo[i]) for i in range(3)) <= tol

    borde_total = borde_fondo = dentro_total = dentro_fondo = 0
    for y in range(ph):
        for x in range(pw):
            f = es_fondo(px[x, y])
            if x < m or y < m or x >= pw - m or y >= ph - m:
                borde_total += 1
                borde_fondo += f
            else:
                dentro_total += 1
                dentro_fondo += f

    pct_borde = borde_fondo / borde_total if borde_total else 0
    pct_dibujo = 1 - (dentro_fondo / dentro_total if dentro_total else 1)
    nota = f"{ancho}x{alto}, borde de fondo {pct_borde:.0%}, dibujo {pct_dibujo:.0%} del cuadro"
    if pct_borde < reglas.get("min_borde_fondo", 0.97):
        return False, "toca el borde o el fondo no es liso: " + nota
    if pct_dibujo < reglas.get("min_dibujo", 0.05):
        return False, "casi no hay dibujo: " + nota
    if pct_dibujo > reglas.get("max_dibujo", 0.85):
        return False, "el dibujo ocupa demasiado: " + nota
    return True, nota


def quitar_fondo(img, opciones):
    """Quita un fondo de color liso (croma). Devuelve una imagen RGBA."""
    from PIL import Image, ImageChops, ImageMath
    key = hex_a_rgb(opciones.get("color", "#00FF00"))
    t1 = int(opciones.get("tolerancia", 90))        # suma de diferencias <= t1: transparente
    t2 = int(opciones.get("borde_suave", 200))      # suma >= t2: opaco; entre medias: suave
    img = img.convert("RGB")
    diff = ImageChops.difference(img, Image.new("RGB", img.size, key))
    dr, dg, db = diff.split()
    evaluar = getattr(ImageMath, "lambda_eval", None)
    if evaluar:
        alfa = evaluar(lambda a: (((a["r"] + a["g"] + a["b"]) - t1) * 255 / max(1, t2 - t1)),
                       r=dr, g=dg, b=db)
    else:  # Pillow antiguo
        alfa = ImageMath.eval(f"((r+g+b)-{t1})*255/{max(1, t2 - t1)}", r=dr, g=dg, b=db)
    alfa = alfa.convert("L")  # convertir a L recorta a 0..255

    # quitar el reflejo del color del fondo en los bordes semitransparentes
    canales = list(img.split())
    dominante = max(range(3), key=lambda i: key[i])
    otros = [canales[i] for i in range(3) if i != dominante]
    tope = ImageChops.darker(canales[dominante], ImageChops.lighter(otros[0], otros[1]))
    solo_bordes = alfa.point(lambda v: 255 if v >= 250 else 0)
    canales[dominante] = Image.composite(canales[dominante], tope, solo_bordes)
    salida = Image.merge("RGB", canales)
    salida.putalpha(alfa)
    return salida


def procesar_descarga(origen, destino, config):
    """Mueve la descarga al destino. Convierte formato y quita fondo si se pide.
    Devuelve la ruta final."""
    ext_dest = os.path.splitext(destino)[1].lower()
    ext_orig = os.path.splitext(origen)[1].lower()
    fondo = config.get("quitar_fondo")
    if fondo and not hay_pillow():
        salir("ERROR: quitar_fondo necesita Pillow. Ejecuta: gi.py doctor")
    if fondo:
        from PIL import Image
        final = os.path.splitext(destino)[0] + ".png"
        with Image.open(origen) as img:
            quitar_fondo(img, fondo if isinstance(fondo, dict) else {}).save(final)
        # se guarda tambien el original con fondo, por si hay que repetir el recorte
        orig_dir = os.path.join(os.path.dirname(final), "_originales")
        os.makedirs(orig_dir, exist_ok=True)
        shutil.move(origen, os.path.join(orig_dir, os.path.basename(os.path.splitext(final)[0]) + ext_orig))
        return final
    if ext_dest != ext_orig and config.get("convertir_a_destino", True) and hay_pillow():
        from PIL import Image
        with Image.open(origen) as img:
            if ext_dest in (".jpg", ".jpeg"):
                img.convert("RGB").save(destino, quality=95)
            else:
                img.save(destino)
        os.remove(origen)
        return destino
    final = destino if ext_dest == ext_orig else os.path.splitext(destino)[0] + ext_orig
    shutil.move(origen, final)
    return final


def hacer_miniatura(lote, id_, ruta):
    if not hay_pillow():
        return None
    from PIL import Image
    from PIL import features
    carpeta = os.path.join(lote, ".miniaturas")
    os.makedirs(carpeta, exist_ok=True)
    borrar_miniaturas(lote, id_)
    # El mod gemini-imagenes-panel manda todas las miniaturas en cada dibujo y panel.html las
    # carga todas a la vez: tienen que pesar poco.
    # WebP de 176 px pesa unos 3 KB y guarda la transparencia; si no hay WebP, PNG.
    webp = features.check("webp")
    destino = os.path.join(carpeta, f"{id_}.webp" if webp else f"{id_}.png")
    try:
        with Image.open(ruta) as img:
            img = img.convert("RGBA")
            img.thumbnail((176, 176))
            if webp:
                img.save(destino, "WEBP", quality=75, method=6)
            else:
                img.quantize(256, method=Image.Quantize.FASTOCTREE).save(destino, optimize=True)
        return os.path.relpath(destino, lote)
    except Exception:  # noqa: BLE001
        return None


def borrar_miniaturas(lote, id_):
    for ext in (".webp", ".png"):
        mini = os.path.join(lote, ".miniaturas", f"{id_}{ext}")
        if os.path.exists(mini):
            os.remove(mini)


# ---------------------------------------------------------------- panel

def escribir_panel(lote, config=None, filas=None, registro=None, estado=None):
    """Escribe panel-datos.js, que panel.html relee cada 2 s."""
    config = config or leer_config(lote)
    filas = filas if filas is not None else leer_prompts(lote)
    registro = registro if registro is not None else leer_registro(lote)
    estado = estado or leer_estado(lote)
    items = []
    segs = []
    for f in filas:
        r = registro.get(f["id"], {})
        mini = next((os.path.join(".miniaturas", f"{f['id']}{ext}") for ext in (".webp", ".png")
                     if os.path.exists(os.path.join(lote, ".miniaturas", f"{f['id']}{ext}"))), "")
        archivo = r.get("archivo", "")
        if r.get("segundos"):
            try:
                segs.append(float(r["segundos"]))
            except ValueError:
                pass
        items.append({
            "id": f["id"], "grupo": f["grupo"], "prompt": f["prompt"], "destino": f["destino"],
            "estado": r.get("estado", "pendiente"), "intentos": r.get("intentos", "0"),
            "nota": r.get("nota", ""), "archivo": archivo,
            "mini": mini or archivo,
        })
    datos = {
        "version": VERSION, "nombre": config.get("nombre"), "lote": lote,
        "fase": estado.get("fase"), "motivo": estado.get("motivo", ""),
        "actual": estado.get("actual"), "inicio": estado.get("inicio"),
        "actualizado": time.time(), "objetivo_ok": config.get("objetivo_ok", 0.95),
        "segundos_medios": (sum(segs[-15:]) / len(segs[-15:])) if segs else None,
        "items": items, "eventos": estado.get("eventos", [])[-40:],
        "uso": resumen_uso(lote, config, registro, estado),
    }
    tmp = os.path.join(lote, "panel-datos.js.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write("window.GI_PANEL = " + json.dumps(datos, ensure_ascii=False) + ";\n")
        f.write("if (window.giPintar) window.giPintar();\n")
    os.replace(tmp, os.path.join(lote, "panel-datos.js"))


def copiar_panel(lote):
    origen = os.path.join(CARPETA_SKILL, "panel.html")
    if os.path.exists(origen):
        shutil.copyfile(origen, os.path.join(lote, "panel.html"))
    return os.path.join(lote, "panel.html")


SERVIDOR = ".panel-servidor.json"


def servidor_vivo(puerto):
    import urllib.request
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{puerto}/panel.html", timeout=1) as r:
            return r.status == 200
    except Exception:  # noqa: BLE001
        return False


def puerto_libre(desde=8765, hasta=8865):
    import socket
    for puerto in range(desde, hasta):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", puerto))
                return puerto
            except OSError:
                continue
    return None


def leer_servidor(lote):
    try:
        with open(os.path.join(lote, SERVIDOR), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def servir_panel(lote):
    """Sirve la carpeta del lote en localhost (solo este ordenador) y deja el servidor en marcha."""
    info = leer_servidor(lote)
    if info and servidor_vivo(info.get("puerto")):
        return info["puerto"], False
    puerto = puerto_libre()
    if puerto is None:
        salir("ERROR: no hay ningun puerto libre entre 8765 y 8864")
    opciones = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "cwd": lote}
    if os.name == "nt":
        opciones["creationflags"] = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    else:
        opciones["start_new_session"] = True
    proc = subprocess.Popen([sys.executable, "-m", "http.server", str(puerto), "--bind", "127.0.0.1",
                             "--directory", lote], **opciones)
    for _ in range(50):
        if servidor_vivo(puerto):
            break
        time.sleep(0.1)
    else:
        proc.terminate()
        salir(f"ERROR: el servidor del panel no arranco en el puerto {puerto}")
    with open(os.path.join(lote, SERVIDOR), "w", encoding="utf-8") as f:
        json.dump({"pid": proc.pid, "puerto": puerto}, f)
    return puerto, True


def parar_panel(lote):
    info = leer_servidor(lote)
    if not info:
        print("No hay ningun servidor del panel en marcha para este lote")
        return
    # solo se para si de verdad sigue sirviendo el panel (el pid podria ser ya de otro programa)
    if servidor_vivo(info.get("puerto")):
        try:
            os.kill(int(info["pid"]), signal.SIGTERM)
        except (OSError, ValueError, KeyError):
            pass
    os.remove(os.path.join(lote, SERVIDOR))
    print("Servidor del panel parado")


# ---------------------------------------------------------------- comandos

def cmd_doctor(lote=None):
    ok_total = True

    def linea(ok, texto, arreglo=""):
        nonlocal ok_total
        ok_total &= ok
        print(f"[{'OK' if ok else 'FALTA'}] {texto}" + (f"\n        -> {arreglo}" if (arreglo and not ok) else ""))

    v = sys.version_info
    linea(v >= (3, 8), f"Python {v.major}.{v.minor} ({sys.executable})", "instala Python 3.8 o mayor")
    linea(hay_pillow(), "Pillow (revisar, convertir, quitar fondo, miniaturas)",
          f"{sys.executable} -m pip install --user pillow   (si falla: anade --break-system-packages)")
    instalada = os.path.expanduser("~/.claude/skills/gemini-imagenes")
    en_sitio = os.path.exists(os.path.join(instalada, "SKILL.md"))
    linea(en_sitio, f"Skill instalada en {instalada}",
          f"mkdir -p ~/.claude/skills && cp -R '{CARPETA_SKILL}' ~/.claude/skills/gemini-imagenes")
    config = leer_config(ruta_lote(lote)) if lote else dict(CONFIG_POR_DEFECTO)
    descargas = os.path.expanduser(config["descargas"])
    linea(os.path.isdir(descargas), f"Carpeta de descargas {descargas}", "cambia 'descargas' en lote.json")
    linea(os.path.exists(os.path.join(CARPETA_SKILL, "panel.html")), "panel.html en la skill",
          "vuelve a copiar la skill completa")
    panel = os.path.expanduser("~/.claude/skills/gemini-imagenes-panel")
    if os.path.exists(os.path.join(panel, ".claude-plugin", "plugin.json")):
        print(f"[OK] Panel en vivo (mod de Claude Code) en {panel}")
    else:
        origen = os.path.join(CARPETA_SKILL, "mod", "gemini-imagenes-panel")
        print(f"[--] Panel en vivo sin instalar (opcional)\n        -> cp -R '{origen}' '{panel}'")
    print("TODO LISTO (falta comprobar el navegador desde Claude)" if ok_total else "HAY COSAS QUE ARREGLAR")


def cmd_nuevo(destino):
    destino = os.path.abspath(os.path.expanduser(destino))
    if dentro_de_la_skill(destino):
        salir(f"ERROR: {destino} esta dentro de la carpeta de la skill, que no se toca. "
              "Elige una carpeta del proyecto, por ejemplo <proyecto>/imagenes-ia/<nombre>")
    if os.path.exists(destino) and os.listdir(destino):
        salir(f"ERROR: {destino} ya existe y no esta vacia. Elige otra carpeta.")
    plantilla = os.path.join(CARPETA_SKILL, "plantilla-lote")
    if not os.path.isdir(plantilla):
        salir(f"ERROR: no encuentro la plantilla en {plantilla}")
    shutil.copytree(plantilla, destino, dirs_exist_ok=True)
    for basura in (".DS_Store",):
        for raiz, _, archivos in os.walk(destino):
            if basura in archivos:
                os.remove(os.path.join(raiz, basura))
    print(f"OK: lote nuevo en {destino}")
    print("Ahora: rellena prompts.csv y lote.json, pon las referencias en referencia/ y ejecuta 'preparar'.")


def cmd_preparar(lote):
    config = leer_config(lote)
    filas = leer_prompts(lote)
    errores = []
    ids, destinos = set(), set()
    for f in filas:
        if f["id"] in ids:
            errores.append(f"id repetido: {f['id']}")
        ids.add(f["id"])
        if f["destino"] in destinos:
            errores.append(f"destino repetido: {f['destino']}")
        destinos.add(f["destino"])
        if not f["prompt"]:
            errores.append(f"fila {f['id']}: prompt vacio")
        if not f["destino"].lower().endswith(EXTENSIONES):
            errores.append(f"fila {f['id']}: el destino debe acabar en .png, .jpg o .webp")
        ref = ruta_referencia(lote, f)
        if ref and not os.path.exists(ref):
            errores.append(f"fila {f['id']}: no existe la referencia {ref}")
        elif ref and os.path.getsize(ref) > 10 * 1024 * 1024:
            errores.append(f"fila {f['id']}: la referencia pesa mas de 10 MB y el navegador no la puede subir "
                           f"({ref}). Reducela (por ejemplo a 2048 px) y vuelve a preparar")
    if not filas:
        errores.append("prompts.csv no tiene ninguna fila")
    if config.get("quitar_fondo") and not hay_pillow():
        errores.append("lote.json pide quitar_fondo pero falta Pillow (gi.py doctor)")
    if errores:
        salir("ERROR en el lote:\n- " + "\n- ".join(errores))

    descargas = os.path.expanduser(config["descargas"])
    if not os.path.isdir(descargas):
        salir(f"ERROR: no existe la carpeta de descargas {descargas} (cambiala en lote.json)")

    registro = leer_registro(lote)
    nuevas = 0
    for f in filas:
        if f["id"] not in registro:
            registro[f["id"]] = {k: "" for k in COLUMNAS_REGISTRO}
            registro[f["id"]].update({"id": f["id"], "estado": "pendiente", "intentos": "0"})
            nuevas += 1
    escribir_registro(lote, registro, [f["id"] for f in filas])
    os.makedirs(os.path.join(lote, config["salida"]), exist_ok=True)
    estado = leer_estado(lote)
    if estado.get("fase") in (None, "preparado", "terminado") or nuevas:
        estado["fase"] = "preparado"
    evento(estado, f"Lote preparado: {len(filas)} imágenes")
    escribir_estado(lote, estado)
    panel = copiar_panel(lote)
    escribir_panel(lote, config, filas, registro, estado)

    print(f"OK: {len(filas)} filas, {nuevas} nuevas en registro.csv")
    print(f"Descargas: {descargas}")
    print(f"Revision automatica: {'si' if config.get('revisar') else 'no'}; "
          f"quitar fondo: {'si' if config.get('quitar_fondo') else 'no'}; Pillow: {'si' if hay_pillow() else 'NO'}")
    print(f"Panel: {panel}")
    cmd_informe(lote, breve=True)


def cmd_panel(lote, opciones=()):
    if "--parar" in opciones:
        parar_panel(lote)
        return
    panel = copiar_panel(lote)
    escribir_panel(lote)
    if "--servir" in opciones:
        puerto, nuevo = servir_panel(lote)
        print(f"{'Servidor arrancado' if nuevo else 'El servidor ya estaba en marcha'}: http://localhost:{puerto}/panel.html")
        print(f"Archivo (se abre tambien con doble clic, sin servidor): {panel}")
    else:
        print(panel)


def cmd_siguiente(lote):
    config = leer_config(lote)
    filas = leer_prompts(lote)
    registro = leer_registro(lote)
    estado = leer_estado(lote)
    max_int = int(config["max_intentos"])

    for f in filas:
        r = registro.get(f["id"])
        if r is None:
            salir("ERROR: hay filas nuevas sin preparar. Ejecuta primero: gi.py preparar")
        if r["estado"] == "ok" or int(r["intentos"] or 0) >= max_int:
            continue
        nuevo_chat = (estado.get("grupo_actual") != f["grupo"]
                      or int(estado.get("en_chat", 0)) >= int(config["max_por_chat"]))
        if not estado.get("inicio") or estado.get("fase") in ("preparado", "terminado"):
            estado["inicio"] = time.time()
        estado["fase"] = "generando"
        estado["motivo"] = ""
        estado["actual"] = {"id": f["id"], "prompt": f["prompt"], "desde": time.time(),
                            "intento": int(r["intentos"] or 0) + 1}
        escribir_estado(lote, estado)
        escribir_panel(lote, config, filas, registro, estado)
        print(json.dumps({
            "id": f["id"],
            "grupo": f["grupo"],
            "nuevo_chat": nuevo_chat,
            "referencia": ruta_referencia(lote, f),
            "prompt": prompt_completo(config, f),
            "intento": int(r["intentos"] or 0) + 1,
            "destino": os.path.join(lote, config["salida"], f["destino"]),
            "comprobar_uso": toca_comprobar_uso(config, registro, estado),
        }, ensure_ascii=False, indent=2))
        return

    agotadas = [f["id"] for f in filas
                if registro[f["id"]]["estado"] != "ok" and int(registro[f["id"]]["intentos"] or 0) >= max_int]
    if estado.get("fase") != "terminado":
        estado["fase"] = "terminado"
        estado["actual"] = None
        evento(estado, "Lote terminado", "fin")
        escribir_estado(lote, estado)
        escribir_panel(lote, config, filas, registro, estado)
    print(json.dumps({"fin": True, "agotadas": agotadas}, ensure_ascii=False))


def cmd_chat_nuevo(lote, grupo):
    estado = leer_estado(lote)
    estado["grupo_actual"] = grupo
    estado["en_chat"] = 0
    evento(estado, f"Chat nuevo en Gemini (grupo {grupo})")
    escribir_estado(lote, estado)
    escribir_panel(lote, estado=estado)
    print(f"OK: chat nuevo para el grupo {grupo}")


def cmd_marca(lote):
    ruta_lote(lote)
    print(f"{time.time():.3f}")


def buscar_descarga(descargas, desde, espera_s):
    limite = time.time() + espera_s
    while True:
        candidatos = []
        en_curso = False
        for nombre in os.listdir(descargas):
            ruta = os.path.join(descargas, nombre)
            if not os.path.isfile(ruta):
                continue
            if nombre.endswith((".crdownload", ".download", ".part")):
                if os.path.getmtime(ruta) >= desde:
                    en_curso = True
                continue
            if nombre.lower().endswith(EXTENSIONES) and os.path.getmtime(ruta) >= desde:
                candidatos.append((os.path.getmtime(ruta), ruta))
        if candidatos and not en_curso:
            candidatos.sort()
            ruta = candidatos[-1][1]
            tam1 = os.path.getsize(ruta)
            time.sleep(0.5)
            if os.path.getsize(ruta) == tam1 and tam1 > 0:
                return ruta, len(candidatos)
        if time.time() >= limite:
            return None, 0
        time.sleep(1)


def cmd_guardar(lote, id_, marca):
    config = leer_config(lote)
    filas = leer_prompts(lote)
    fila = next((f for f in filas if f["id"] == id_), None)
    if fila is None:
        salir(f"ERROR: no hay fila con id {id_}")
    registro = leer_registro(lote)
    estado = leer_estado(lote)
    orden = [f["id"] for f in filas]
    r = registro[id_]
    r["intentos"] = str(int(r["intentos"] or 0) + 1)
    r["fecha"] = ahora()

    def terminar(codigo, texto, tipo, corto=None):
        evento(estado, corto or texto, tipo)
        escribir_registro(lote, registro, orden)
        escribir_estado(lote, estado)
        escribir_panel(lote, config, filas, registro, estado)
        print(texto)
        if codigo:
            sys.exit(codigo)

    descargas = os.path.expanduser(config["descargas"])
    try:
        desde = float(marca)
    except ValueError:
        salir("ERROR: la marca debe ser el numero que dio 'gi.py marca'")

    ruta, n = buscar_descarga(descargas, desde, float(config["espera_descarga_s"]))
    if ruta is None:
        r["estado"], r["nota"] = "error", "no aparecio ninguna descarga nueva"
        terminar(2, f"FALLO {id_}: no aparecio ninguna imagen nueva en {descargas}", "error",
                 f"{id_}: no llegó la descarga")

    huella = sha1(ruta)
    repetida = [k for k, v in registro.items() if k != id_ and v.get("sha1") == huella and v["estado"] == "ok"]
    if repetida:
        r["estado"], r["nota"] = "error", f"imagen repetida (igual que {repetida[0]})"
        os.remove(ruta)
        terminar(2, f"FALLO {id_}: la descarga es la misma imagen que {repetida[0]}", "error",
                 f"{id_}: imagen repetida de {repetida[0]}")

    # la revision se hace sobre la descarga original (con su fondo)
    reglas = config.get("revisar")
    ok, nota = (True, "sin revision") if not reglas else revisar_imagen(ruta, reglas)
    if n > 1:
        nota += f"; aviso: habia {n} descargas nuevas, se uso la ultima"

    destino = os.path.join(lote, config["salida"], fila["destino"])
    if not ok:
        destino = os.path.join(lote, config["salida"], "_descartadas",
                               f"{id_}_intento{r['intentos']}{os.path.splitext(ruta)[1].lower()}")
        os.makedirs(os.path.dirname(destino), exist_ok=True)
        shutil.move(ruta, destino)
        r["estado"], r["nota"], r["archivo"], r["sha1"] = "revisar_falla", nota, os.path.relpath(destino, lote), ""
        terminar(3, f"FALLA REVISION {id_}: {nota}", "aviso", f"{id_} no pasó la revisión: {nota.split(':')[0]}")

    os.makedirs(os.path.dirname(destino), exist_ok=True)
    final = procesar_descarga(ruta, destino, config)
    actual = estado.get("actual") or {}
    if actual.get("id") == id_ and actual.get("desde"):
        r["segundos"] = f"{time.time() - float(actual['desde']):.0f}"
    r["estado"], r["nota"], r["archivo"], r["sha1"] = "ok", nota, os.path.relpath(final, lote), huella
    hacer_miniatura(lote, id_, final)
    estado["grupo_actual"] = fila["grupo"]
    estado["en_chat"] = int(estado.get("en_chat", 0)) + 1
    estado["actual"] = None
    terminar(0, f"OK {id_}: {r['archivo']} ({nota})", "ok", f"{id_} lista" + (f" en {r['segundos']} s" if r.get("segundos") else ""))


def cmd_fallo(lote, id_, motivo):
    config = leer_config(lote)
    filas = leer_prompts(lote)
    registro = leer_registro(lote)
    if id_ not in registro:
        salir(f"ERROR: no hay fila con id {id_}")
    r = registro[id_]
    r["intentos"] = str(int(r["intentos"] or 0) + 1)
    r["estado"], r["fecha"], r["nota"] = "error", ahora(), motivo
    estado = leer_estado(lote)
    estado["actual"] = None
    evento(estado, f"{id_}: {motivo}", "error")
    escribir_registro(lote, registro, [f["id"] for f in filas])
    escribir_estado(lote, estado)
    escribir_panel(lote, config, filas, registro, estado)
    print(f"Apuntado fallo en {id_}: {motivo}")


def cmd_repetir(lote, ids):
    config = leer_config(lote)
    filas = leer_prompts(lote)
    registro = leer_registro(lote)
    estado = leer_estado(lote)
    for id_ in ids:
        if id_ not in registro:
            salir(f"ERROR: no hay fila con id {id_}")
        r = registro[id_]
        archivo = os.path.join(lote, r.get("archivo", "")) if r.get("archivo") else None
        if archivo and os.path.isfile(archivo) and "_descartadas" not in archivo:
            carpeta = os.path.join(lote, config["salida"], "_descartadas")
            os.makedirs(carpeta, exist_ok=True)
            shutil.move(archivo, os.path.join(carpeta, f"{id_}_rechazada_{int(time.time())}{os.path.splitext(archivo)[1]}"))
        borrar_miniaturas(lote, id_)
        r.update({"estado": "pendiente", "intentos": "0", "archivo": "", "sha1": "", "segundos": "",
                  "nota": "para repetir"})
        evento(estado, f"{id_}: se repetirá", "aviso")
    if estado.get("fase") == "terminado":
        estado["fase"] = "preparado"
    escribir_registro(lote, registro, [f["id"] for f in filas])
    escribir_estado(lote, estado)
    escribir_panel(lote, config, filas, registro, estado)
    print(f"OK: {len(ids)} imagen(es) pendientes de repetir: {', '.join(ids)}")


# ---------------------------------------------------------------- uso de Gemini

ARCHIVO_COSTE = os.path.expanduser("~/.config/gemini-imagenes/uso.json")


def listas(registro):
    return sum(1 for r in registro.values() if r.get("estado") == "ok")


def coste_guardado():
    try:
        with open(ARCHIVO_COSTE, encoding="utf-8") as f:
            return float(json.load(f).get("pct_por_imagen"))
    except (OSError, ValueError, TypeError):
        return None


def guardar_coste(valor):
    try:
        os.makedirs(os.path.dirname(ARCHIVO_COSTE), exist_ok=True)
        with open(ARCHIVO_COSTE, "w", encoding="utf-8") as f:
            json.dump({"pct_por_imagen": round(valor, 3), "fecha": ahora()}, f)
    except OSError:
        pass


def coste_por_imagen(estado):
    """Porcentaje del uso de Gemini que gasta cada imagen, aprendido de las lecturas."""
    hist = estado.get("uso_hist", [])
    costes = []
    for a, b in zip(hist, hist[1:]):
        # solo lecturas de la misma ventana de uso (misma hora de restablecimiento) y con imagenes nuevas
        if a.get("restablece") == b.get("restablece") and b["listas"] > a["listas"] and b["pct"] >= a["pct"]:
            costes.append((b["pct"] - a["pct"]) / (b["listas"] - a["listas"]))
    if costes:
        return sum(costes[-5:]) / len(costes[-5:]), "medido en este lote"
    guardado = coste_guardado()
    if guardado:
        return guardado, "medido en lotes anteriores"
    return None, "sin medir todavia"


def resumen_uso(lote, config, registro, estado):
    u = estado.get("uso")
    if not u:
        return None
    coste, origen = coste_por_imagen(estado)
    tope = float(config.get("uso_max_pct", 95))
    caben = None
    if coste and coste > 0:
        caben = max(0, int((tope - u["pct"]) / coste))
    return {**u, "coste": coste, "coste_origen": origen, "caben": caben, "tope": tope,
            "pendientes": sum(1 for r in registro.values() if r.get("estado") != "ok")}


def toca_comprobar_uso(config, registro, estado):
    u = estado.get("uso")
    if not u:
        return True
    if time.time() - float(u.get("t", 0)) > 30 * 60:
        return True
    return listas(registro) - int(u.get("listas", 0)) >= int(config.get("comprobar_uso_cada", 5))


def numero_pct(texto):
    try:
        return float(str(texto).replace("%", "").replace(",", ".").strip())
    except ValueError:
        salir(f"ERROR: '{texto}' no es un porcentaje (escribe solo el numero, por ejemplo 68)")


def cmd_uso(lote, args):
    if len(args) < 2:
        salir('Uso: gi.py uso <lote> <pct> "<se restablece>" [<pct semanal> "<se restablece semanal>"]')
    config = leer_config(lote)
    filas = leer_prompts(lote)
    registro = leer_registro(lote)
    estado = leer_estado(lote)
    lectura = {"pct": numero_pct(args[0]), "restablece": args[1].strip(), "t": time.time(),
               "listas": listas(registro)}
    if len(args) >= 3:
        lectura["semanal"] = numero_pct(args[2])
        lectura["restablece_semanal"] = args[3].strip() if len(args) >= 4 else ""
    estado["uso"] = lectura
    estado["uso_hist"] = (estado.get("uso_hist", []) + [lectura])[-30:]
    coste, origen = coste_por_imagen(estado)
    if coste and origen == "medido en este lote":
        guardar_coste(coste)

    tope = float(config.get("uso_max_pct", 95))
    pendientes = sum(1 for f in filas if registro.get(f["id"], {}).get("estado") != "ok")
    semanal = lectura.get("semanal")
    caben = int((tope - lectura["pct"]) / coste) if coste and coste > 0 else None

    print(f"Uso de Gemini: {lectura['pct']:g} % (se restablece {lectura['restablece']})"
          + (f" · semanal {semanal:g} %" + (f" (se restablece {lectura['restablece_semanal']})"
                                            if lectura.get("restablece_semanal") else "") if semanal is not None else ""))
    if coste:
        print(f"Cada imagen gasta unos {coste:.1f} puntos ({origen}): caben unas {max(0, caben)} "
              f"antes del {tope:g} %. Quedan {pendientes} en el lote.")
    else:
        print(f"Todavia no se sabe cuanto gasta cada imagen ({origen}). Quedan {pendientes} en el lote.")

    motivo = None
    if lectura["pct"] >= tope:
        motivo = f"límite de uso de Gemini ({lectura['pct']:g} %), se restablece {lectura['restablece']}"
    elif semanal is not None and semanal >= tope:
        motivo = (f"límite semanal de Gemini ({semanal:g} %)"
                  + (f", se restablece {lectura['restablece_semanal']}" if lectura.get("restablece_semanal") else ""))
    elif coste and lectura["pct"] + coste > tope:
        motivo = (f"no cabe otra imagen en el uso de Gemini ({lectura['pct']:g} %), "
                  f"se restablece {lectura['restablece']}")

    if motivo:
        estado["fase"] = "parado"
        estado["motivo"] = motivo
        estado["actual"] = None
        evento(estado, f"Parado: {motivo}", "aviso")
        decision = "PARAR"
    else:
        if estado.get("fase") == "parado":
            estado["fase"], estado["motivo"] = "preparado", ""
        texto = f"Uso de Gemini {lectura['pct']:g} %"
        if caben is not None:
            texto += f": caben unas {caben} imágenes más"
        evento(estado, texto + f" (se restablece {lectura['restablece']})")
        decision = "SEGUIR"
    escribir_estado(lote, estado)
    escribir_panel(lote, config, filas, registro, estado)
    if decision == "SEGUIR" and caben is not None and caben < pendientes:
        print(f"AVISO: no caben todas. Se hara hasta el limite y luego se parara.")
    print(f"DECISION: {decision}" + (f" - {motivo}" if motivo else ""))
    if decision == "PARAR":
        sys.exit(4)


def cmd_parar(lote, motivo):
    estado = leer_estado(lote)
    estado["fase"] = "parado"
    estado["motivo"] = motivo
    estado["actual"] = None
    evento(estado, f"Parado: {motivo}", "aviso")
    escribir_estado(lote, estado)
    escribir_panel(lote, estado=estado)
    print(f"Lote parado: {motivo}")


def cmd_informe(lote, breve=False):
    config = leer_config(lote)
    filas = leer_prompts(lote)
    registro = leer_registro(lote)
    total = len(filas)
    cuenta = {}
    for f in filas:
        e = registro.get(f["id"], {}).get("estado", "sin preparar")
        cuenta[e] = cuenta.get(e, 0) + 1
    ok = cuenta.get("ok", 0)
    print(f"Lote: {lote}")
    print(f"Total: {total} | " + " | ".join(f"{k}: {v}" for k, v in sorted(cuenta.items())))
    if breve:
        return

    huellas = [registro[f["id"]]["sha1"] for f in filas if registro.get(f["id"], {}).get("estado") == "ok"]
    repetidas = len(huellas) - len(set(huellas))
    perdidas = [f["id"] for f in filas
                if registro.get(f["id"], {}).get("estado") == "ok"
                and not os.path.exists(os.path.join(lote, registro[f["id"]].get("archivo", "")))]
    segs = []
    for f in filas:
        try:
            segs.append(float(registro.get(f["id"], {}).get("segundos") or ""))
        except ValueError:
            pass
    objetivo = float(config.get("objetivo_ok", 0.95))
    cumple = total > 0 and ok / total >= objetivo and repetidas == 0 and not perdidas
    print(f"Correctas: {ok}/{total} ({ok / total:.0%})" if total else "Correctas: 0/0")
    print(f"Repetidas: {repetidas} | Archivos que faltan: {len(perdidas)}")
    if segs:
        print(f"Tiempo medio por imagen: {sum(segs) / len(segs):.0f} s")
    u = leer_estado(lote).get("uso")
    if u:
        print(f"Ultimo uso de Gemini leido: {u['pct']:g} % (se restablece {u['restablece']})")
    print(f"Objetivo: {objetivo:.0%} correctas, 0 repetidas, 0 perdidas")
    print("RESULTADO: CUMPLE EL ESTANDAR" if cumple else "RESULTADO: NO CUMPLE TODAVIA")
    malas = [(f["id"], registro[f["id"]]["estado"], registro[f["id"]]["nota"]) for f in filas
             if f["id"] in registro and registro[f["id"]]["estado"] != "ok"]
    if malas:
        print("Pendientes o con problemas:")
        for id_, e, n in malas:
            print(f"  - {id_}: {e} {('- ' + n) if n else ''}")


def main():
    args = sys.argv[1:]
    if not args:
        salir(__doc__)
    cmd = args[0]
    if cmd == "doctor":
        cmd_doctor(args[1] if len(args) > 1 else None)
        return
    if cmd == "nuevo" and len(args) == 2:
        cmd_nuevo(args[1])
        return
    if len(args) < 2:
        salir(__doc__)
    lote = ruta_lote(args[1])
    if cmd == "preparar":
        cmd_preparar(lote)
    elif cmd == "panel":
        cmd_panel(lote, args[2:])
    elif cmd == "siguiente":
        cmd_siguiente(lote)
    elif cmd == "chat-nuevo" and len(args) == 3:
        cmd_chat_nuevo(lote, args[2])
    elif cmd == "marca":
        cmd_marca(lote)
    elif cmd == "guardar" and len(args) == 4:
        cmd_guardar(lote, args[2], args[3])
    elif cmd == "fallo" and len(args) == 4:
        cmd_fallo(lote, args[2], args[3])
    elif cmd == "repetir" and len(args) >= 3:
        cmd_repetir(lote, args[2:])
    elif cmd == "parar" and len(args) == 3:
        cmd_parar(lote, args[2])
    elif cmd == "uso":
        cmd_uso(lote, args[2:])
    elif cmd == "informe":
        cmd_informe(lote)
    else:
        salir(__doc__)


if __name__ == "__main__":
    main()

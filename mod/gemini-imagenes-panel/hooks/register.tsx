// gemini-imagenes-panel: panel lateral con el progreso en vivo de la skill gemini-imagenes.
//
// Lee los archivos de cada lote (prompts.csv, registro.csv, estado.json, lote.json y
// .miniaturas/) cada 2 s. Descubre el lote cuando Claude ejecuta gi.py, y se abre solo
// al empezar a generar. También se abre con /gemini-panel [carpeta del lote].
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'

import type { GiActual, GiEvento, GiItem, GiLote, GiMini, GiUso } from '../types'

const PANE = 'gemini-imagenes'
const TITULO = 'Imágenes · Gemini'
const CADA_MS = 2000
const QUIETO_S = 300
const MAX_MINIS = 30
// La app de escritorio descarta un dibujo de 1 MB: tope de caracteres de imagen por dibujo.
const PRESUPUESTO_IMG = 250_000
const MAX_FICHAS = 48
const MAX_SVG = 130_000

const loteRef = atom({ plugin: 'gemini-imagenes-panel', key: 'lote' } as const, null, { shape: 'lote-1' })
const lotesRef = atom({ plugin: 'gemini-imagenes-panel', key: 'lotes' } as const, [], { shape: 'lotes-1' })
const datosRef = atom({ plugin: 'gemini-imagenes-panel', key: 'datos' } as const, null, { shape: 'datos-4' })
const quietoRef = atom({ plugin: 'gemini-imagenes-panel', key: 'quieto' } as const, false, { shape: 'quieto-1' })
const cerradoRef = atom({ plugin: 'gemini-imagenes-panel', key: 'cerrado' } as const, false, { shape: 'cerrado-1' })

type $ = EngineInterface

// Cachés de este entorno (un recargado las vacía, y no pasa nada).
let firma = ''
const miniaturas = new Map<string, string | null>()

// ------------------------------------------------------------------ lectura

function csv(texto: string): Record<string, string>[] {
  const t = texto.replace(/^﻿/, '')
  const filas: string[][] = []
  let fila: string[] = []
  let campo = ''
  let entre = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (entre) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          campo += '"'
          i++
        } else entre = false
      } else campo += c
    } else if (c === '"') entre = true
    else if (c === ',') {
      fila.push(campo)
      campo = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      fila.push(campo)
      filas.push(fila)
      fila = []
      campo = ''
    } else campo += c
  }
  if (campo !== '' || fila.length) {
    fila.push(campo)
    filas.push(fila)
  }
  const [cabecera, ...resto] = filas
  if (!cabecera) return []
  const claves = cabecera.map(k => k.trim())
  return resto
    .filter(f => f.some(x => x.trim() !== ''))
    .map(f => Object.fromEntries(claves.map((k, i) => [k, (f[i] ?? '').trim()])))
}

function numero(v: unknown): number | null {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : null
}

function fechaLocal(v: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(v)
  if (!m) return null
  const [a, mes, dia, h, min, s] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number]
  return new Date(a, mes - 1, dia, h, min, s).getTime() / 1000
}

function rutaCorta(ruta: string): string {
  const partes = ruta.replace(/[\\/]+$/, '').split(/[\\/]/)
  return partes.length > 2 ? `…/${partes.slice(-2).join('/')}` : ruta
}

function nombreCarpeta(ruta: string): string {
  return ruta.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ruta
}

async function leerTexto($: $, ruta: string): Promise<string> {
  return $.fs.read(ruta).catch(() => '')
}

async function leerJson($: $, ruta: string): Promise<Record<string, unknown>> {
  try {
    const v: unknown = JSON.parse(await $.fs.read(ruta))
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

async function leerLote($: $, ruta: string, minis: Record<string, GiMini>): Promise<GiLote> {
  const [promptsTxt, registroTxt, estado, config] = await Promise.all([
    leerTexto($, `${ruta}/prompts.csv`),
    leerTexto($, `${ruta}/registro.csv`),
    leerJson($, `${ruta}/estado.json`),
    leerJson($, `${ruta}/lote.json`),
  ])
  const registro = new Map(csv(registroTxt).map(r => [r.id, r]))
  const items: GiItem[] = csv(promptsTxt)
    .filter(p => p.id)
    .map(p => {
      const id = p.id ?? ''
      const r = registro.get(id) ?? {}
      return {
        id,
        prompt: p.prompt ?? '',
        destino: p.destino ?? '',
        estado: r.estado || 'pendiente',
        nota: r.nota ?? '',
        archivo: r.archivo ?? '',
        intentos: numero(r.intentos) ?? 0,
        segundos: numero(r.segundos),
        fecha: r.fecha ? fechaLocal(r.fecha) : null,
      }
    })
  const a = estado.actual as Record<string, unknown> | null | undefined
  const actual: GiActual | null =
    a && typeof a.id === 'string'
      ? {
          id: a.id,
          prompt: String(a.prompt ?? ''),
          desde: numero(a.desde) ?? 0,
          intento: numero(a.intento) ?? 1,
        }
      : null
  const eventos: GiEvento[] = Array.isArray(estado.eventos)
    ? (estado.eventos as Record<string, unknown>[]).slice(-12).map(ev => ({
        t: numero(ev.t) ?? 0,
        tipo: String(ev.tipo ?? 'info'),
        texto: String(ev.texto ?? ''),
      }))
    : []
  return {
    ruta,
    nombre: String(config.nombre || '') || nombreCarpeta(ruta),
    fase: String(estado.fase || 'preparado'),
    motivo: String(estado.motivo || ''),
    actual,
    actualizado: numero(estado.actualizado),
    inicio: numero(estado.inicio),
    items,
    eventos,
    minis,
    uso: await leerUso($, estado, config),
  }
}

// Uso de Gemini: lo mismo que resumen_uso() de gi.py.
async function leerUso($: $, estado: Record<string, unknown>, config: Record<string, unknown>): Promise<GiUso | null> {
  const u = estado.uso as Record<string, unknown> | null | undefined
  const pct = u ? numero(u.pct) : null
  if (!u || pct === null) return null
  const tope = numero(config.uso_max_pct) ?? 95
  const coste = costeDelLote(estado.uso_hist) ?? (await costeGuardado($))
  return {
    pct,
    restablece: String(u.restablece ?? ''),
    semanal: numero(u.semanal),
    restableceSemanal: String(u.restablece_semanal ?? ''),
    t: numero(u.t),
    coste,
    caben: coste !== null && coste > 0 ? Math.max(0, Math.floor((tope - pct) / coste)) : null,
    tope,
  }
}

// Puntos que gasta cada imagen, de dos lecturas seguidas de la misma ventana con imágenes nuevas.
function costeDelLote(hist: unknown): number | null {
  if (!Array.isArray(hist)) return null
  const lecturas = hist.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
  const costes: number[] = []
  lecturas.forEach((b, k) => {
    const a = k ? lecturas[k - 1] : undefined
    if (!a) return
    const [pa, pb, la, lb] = [numero(a.pct), numero(b.pct), numero(a.listas), numero(b.listas)]
    if (pa === null || pb === null || la === null || lb === null) return
    if (a.restablece === b.restablece && lb > la && pb >= pa) costes.push((pb - pa) / (lb - la))
  })
  const ult = costes.slice(-5)
  return ult.length ? ult.reduce((x, y) => x + y, 0) / ult.length : null
}

// Lo que gi.py aprendió en lotes anteriores (~/.config/gemini-imagenes/uso.json).
async function costeGuardado($: $): Promise<number | null> {
  const casa = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE'))
  if (!casa) return null
  const v = numero((await leerJson($, `${casa}/.config/gemini-imagenes/uso.json`)).pct_por_imagen)
  return v !== null && v > 0 ? v : null
}

function fmtPct(n: number): string {
  return String(Math.round(n * 10) / 10)
}

async function refrescar($: $, forzar = false): Promise<void> {
  const ruta = await read($, loteRef)
  if (!ruta) return
  const marcas = await Promise.all(
    ['estado.json', 'registro.csv', 'prompts.csv', 'lote.json'].map(a =>
      $.fs
        .stat(`${ruta}/${a}`)
        .then(s => s.mtimeMs)
        .catch(() => 0),
    ),
  )
  const lista = await $.fs.list(`${ruta}/.miniaturas`).catch(() => [])
  const minis: Record<string, GiMini> = {}
  for (const m of lista) {
    const r = m.kind === 'file' ? /^(.+)\.(webp|png)$/.exec(m.name) : null
    if (!r) continue
    const [, id = '', ext = ''] = r
    if (!minis[id] || ext === 'webp') minis[id] = { ext, mtime: m.mtimeMs }
  }
  const nueva = `${ruta}|${marcas.join(',')}|${Object.entries(minis)
    .map(([id, v]) => `${id}.${v.ext}@${v.mtime}`)
    .join(';')}`
  if (nueva !== firma || forzar) {
    firma = nueva
    const datos = await leerLote($, ruta, minis)
    await update($, datosRef, () => datos)
  }
  const datos = await read($, datosRef)
  const ahora = (await $.clock.now()) / 1000
  const quieto =
    !!datos && datos.fase === 'generando' && !!datos.actualizado && ahora - datos.actualizado > QUIETO_S
  if (quieto !== (await read($, quietoRef))) await update($, quietoRef, () => quieto)
}

async function elegirLote($: $, ruta: string): Promise<void> {
  const limpia = ruta.replace(/[\\/]+$/, '')
  await update($, loteRef, () => limpia)
  const lotes = await update($, lotesRef, l => [limpia, ...(l ?? []).filter(x => x !== limpia)].slice(0, 12))
  await $.store.set('lotes', lotes).catch(() => undefined)
  firma = ''
  await refrescar($, true)
}

async function esLote($: $, ruta: string): Promise<boolean> {
  return $.fs.exists(`${ruta}/prompts.csv`).catch(() => false)
}

async function resolver($: $, texto: string): Promise<string> {
  let r = texto.trim().replace(/^(['"])(.*)\1$/, '$2')
  if (r === '~' || r.startsWith('~/')) r = ((await $.env.get('HOME')) ?? '') + r.slice(1)
  if (!r.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(r)) r = `${await $.session.cwd()}/${r}`
  return r.replace(/\/\.\//g, '/').replace(/[\\/]+$/, '')
}

// Abre el panel. Devuelve por qué no se ve, si la app no pudo colocarlo; null si se ve.
async function abrir($: $, pedido: boolean): Promise<string | null> {
  if (!pedido && (await read($, cerradoRef))) return 'la persona lo cerró en esta sesión'
  if (pedido) await update($, cerradoRef, () => false)
  try {
    const r = await $.ui.open({ id: PANE, title: TITULO })
    return r.isPlaced ? null : `la app no lo colocó (${r.reason})`
  } catch (err) {
    return `la app no lo abrió (${err instanceof Error ? err.message : String(err)})`
  }
}

async function estadoPaneles($: $): Promise<string> {
  const panes = await $.ui.panes().catch(() => [])
  const p = panes.find(x => x.id === PANE)
  if (!p) return 'no hay panel abierto'
  return `panel abierto: ${p.isPlaced ? 'colocado' : 'esperando sin dibujar'}, ${p.isShown ? 'a la vista' : 'en otra pestaña'}`
}

// ------------------------------------------------------------------ formato

function duracion(s: number | null): string {
  if (s === null || !Number.isFinite(s)) return '—'
  const t = Math.max(0, Math.round(s))
  if (t < 60) return `${t} s`
  const m = Math.floor(t / 60)
  const r = t % 60
  if (m < 60) return r ? `${m} min ${r} s` : `${m} min`
  return `${Math.floor(m / 60)} h ${m % 60} min`
}

function hora(t: number): string {
  const d = new Date(t * 1000)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function mediaPorImagen(items: GiItem[]): number | null {
  const segs = items.filter(i => i.estado === 'ok' && i.segundos).map(i => i.segundos as number)
  if (segs.length) {
    const ult = segs.slice(-15)
    return ult.reduce((a, b) => a + b, 0) / ult.length
  }
  // Lotes sin la columna «segundos»: el hueco entre una imagen guardada y la siguiente.
  const fechas = items
    .filter(i => i.estado === 'ok' && i.fecha)
    .map(i => i.fecha as number)
    .sort((a, b) => a - b)
  const huecos: number[] = []
  fechas.forEach((f, k) => {
    const d = k ? f - (fechas[k - 1] ?? f) : 0
    if (d > 0 && d < 600) huecos.push(d)
  })
  if (!huecos.length) return null
  const ult = huecos.slice(-15)
  return ult.reduce((a, b) => a + b, 0) / ult.length
}

const FASES: Record<string, string> = {
  generando: 'Generando',
  terminado: 'Terminado',
  parado: 'Parado',
  preparado: 'Preparado',
}
const ESTADOS: Record<string, string> = {
  ok: 'lista',
  pendiente: 'pendiente',
  error: 'error',
  revisar_falla: 'no pasó la revisión',
}

function xml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
}

// Fichas en SVG: grises neutros con transparencia, para que se lean en tema claro y oscuro.
// Grises neutros con transparencia: se leen igual en tema claro y oscuro.
const GRIS = '#8a8a86'

function svgImagen(base64: string, ext: string, lado: number): string {
  const r = Math.round(lado * 0.11)
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" width="${lado}" height="${lado}">` +
    `<defs><clipPath id="c"><rect width="${lado}" height="${lado}" rx="${r}"/></clipPath></defs>` +
    `<rect width="${lado}" height="${lado}" rx="${r}" fill="#8080801a"/>` +
    `<image href="data:image/${ext};base64,${base64}" width="${lado}" height="${lado}" preserveAspectRatio="xMidYMid slice" clip-path="url(#c)"/>` +
    `<rect x="0.5" y="0.5" width="${lado - 1}" height="${lado - 1}" rx="${r}" fill="none" stroke="#80808033"/>` +
    `</svg>`
  )
}

function svgHueco(texto: string, tipo: 'pendiente' | 'ahora' | 'error', lado: number): string {
  const r = Math.round(lado * 0.11)
  const c = lado / 2
  const borde =
    tipo === 'ahora'
      ? `stroke="${GRIS}" stroke-width="1.5"`
      : tipo === 'error'
        ? `stroke="${GRIS}" stroke-width="1"`
        : `stroke="#80808059" stroke-dasharray="4 4"`
  const centro =
    tipo === 'ahora'
      ? `<circle cx="${c}" cy="${c - 9}" r="4" fill="${GRIS}"><animate attributeName="opacity" values="1;0.15;1" dur="1.6s" repeatCount="indefinite"/></circle>` +
        `<circle cx="${c}" cy="${c - 9}" r="4" fill="none" stroke="${GRIS}"><animate attributeName="r" values="4;12" dur="1.6s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.6;0" dur="1.6s" repeatCount="indefinite"/></circle>`
      : tipo === 'error'
        ? `<text x="${c}" y="${c - 4}" text-anchor="middle" font-family="-apple-system, Helvetica, Arial, sans-serif" font-size="18" fill="${GRIS}">!</text>`
        : ''
  const y = tipo === 'pendiente' ? c + 4 : c + 14
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" width="${lado}" height="${lado}">` +
    `<rect x="0.75" y="0.75" width="${lado - 1.5}" height="${lado - 1.5}" rx="${r}" fill="#8080800d" ${borde}/>` +
    centro +
    `<text x="${c}" y="${y}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="11" fill="${GRIS}">${xml(texto)}</text>` +
    `</svg>`
  )
}

// Barras en SVG. Dos juegos de grises: claro por defecto y oscuro con prefers-color-scheme.
// s1 hecho (el más fuerte) · s2 en curso · s3 problemas o lo que vendrá · s4 fondo de la barra.
const ESTILO_BARRA =
  `<style>.s1{fill:#262624}.s2{fill:#6f6e69}.s3{fill:#a6a59f}.s4{fill:#0000001a}.ln{stroke:#262624}` +
  `@media (prefers-color-scheme: dark){.s1{fill:#efeee9}.s2{fill:#a9a8a2}.s3{fill:#6c6b66}.s4{fill:#ffffff1f}.ln{stroke:#efeee9}}</style>`

type Tramo = { parte: number; clase: 's1' | 's2' | 's3'; rayado?: boolean; late?: boolean }

// Barra redondeada de ancho a, alto h: tramos seguidos (partes de 0 a 1) y marcas verticales.
function svgBarra(a: number, h: number, tramos: Tramo[], marcas: number[] = []): string {
  const r = h / 2
  let x = 0
  let cuerpo = ''
  for (const t of tramos) {
    const w = Math.max(0, Math.min(1, t.parte)) * a
    if (w <= 0) continue
    const relleno = t.rayado ? `fill="url(#rayas)"` : `class="${t.clase}"`
    const late = t.late ? `<animate attributeName="opacity" values="1;0.35;1" dur="1.6s" repeatCount="indefinite"/>` : ''
    cuerpo += `<rect x="${x.toFixed(1)}" y="0" width="${w.toFixed(1)}" height="${h}" ${relleno}>${late}</rect>`
    x += w
  }
  const lineas = marcas
    .map(f => Math.max(1, Math.min(a - 1, f * a)))
    .map(mx => `<line x1="${mx.toFixed(1)}" y1="-3" x2="${mx.toFixed(1)}" y2="${h + 3}" class="ln" stroke-width="2"/>`)
    .join('')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -3 ${a} ${h + 6}" width="${a}" height="${h + 6}" preserveAspectRatio="none">${ESTILO_BARRA}` +
    `<defs><clipPath id="b"><rect width="${a}" height="${h}" rx="${r}"/></clipPath>` +
    `<pattern id="rayas" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
    `<rect width="6" height="6" class="s4"/><rect width="2.5" height="6" class="s3"/></pattern></defs>` +
    `<g clip-path="url(#b)"><rect width="${a}" height="${h}" class="s4"/>${cuerpo}</g>${lineas}</svg>`
  )
}

// Barritas verticales: segundos de cada imagen, la última más fuerte, y la media en discontinua.
function svgBarritas(a: number, h: number, valores: number[]): string {
  const n = valores.length
  const max = Math.max(...valores, 1)
  const hueco = 3
  const ancho = Math.min(48, (a - hueco * (n - 1)) / n)
  const media = valores.reduce((x, y) => x + y, 0) / n
  const ym = h - (media / max) * (h - 2)
  const barras = valores
    .map((v, k) => {
      const bh = Math.max(2, (v / max) * (h - 2))
      return `<rect x="${(k * (ancho + hueco)).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${ancho.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" class="${k === n - 1 ? 's1' : 's3'}"/>`
    })
    .join('')
  const fin = n * (ancho + hueco) - hueco
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${a} ${h}" width="${a}" height="${h}" preserveAspectRatio="none">${ESTILO_BARRA}${barras}` +
    `<line x1="0" y1="${ym.toFixed(1)}" x2="${fin.toFixed(1)}" y2="${ym.toFixed(1)}" class="ln" stroke-width="1" stroke-dasharray="3 3" opacity="0.6"/></svg>`
  )
}

async function miniatura($: $, ruta: string, id: string, mini: GiMini, lado: number): Promise<string | null> {
  const clave = `${ruta}/${id}.${mini.ext}@${mini.mtime}@${lado}`
  if (miniaturas.has(clave)) return miniaturas.get(clave) ?? null
  let svg: string | null = null
  try {
    const { base64 } = await $.fs.read(`${ruta}/.miniaturas/${id}.${mini.ext}`, { as: 'bytes' })
    const s = svgImagen(base64, mini.ext, lado)
    svg = s.length <= MAX_SVG ? s : null
  } catch {
    svg = null
  }
  for (const k of miniaturas.keys()) if (k.startsWith(`${ruta}/${id}.`)) miniaturas.delete(k)
  miniaturas.set(clave, svg)
  return svg
}

// Orden de las fichas: la que se está haciendo, las listas más nuevas, los problemas y lo pendiente.
function ordenar(datos: GiLote): GiItem[] {
  const actualId = datos.actual?.id
  const peso = (i: GiItem): number =>
    i.id === actualId ? 0 : i.estado === 'ok' ? 1 : i.estado === 'pendiente' ? 3 : 2
  return datos.items
    .map((item, n) => ({ item, n }))
    .sort((a, b) => {
      const d = peso(a.item) - peso(b.item)
      if (d) return d
      if (peso(a.item) === 1) return (b.item.fecha ?? b.n) - (a.item.fecha ?? a.n) || b.n - a.n
      return a.n - b.n
    })
    .map(x => x.item)
}

// ------------------------------------------------------------------ registro

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'gemini-panel',
      description: 'Abre el panel con el progreso de gemini-imagenes',
      argumentHint: '[carpeta del lote]',
    })
    await $.tool.register({
      name: 'abrir_panel',
      description:
        'Abre el panel lateral con el progreso en vivo de la skill gemini-imagenes (porcentaje, tiempos, ' +
        'imagen en marcha y miniaturas). Úsala cuando la persona pida ver o abrir el panel. Dice si la app ' +
        'lo ha podido colocar.',
      inputSchema: {
        type: 'object',
        properties: {
          carpeta: {
            type: 'string',
            description: 'Carpeta del lote a enseñar (opcional; por defecto, el último lote usado).',
          },
        },
      },
    })
    const guardados = await $.store.get('lotes').catch(() => undefined)
    if (Array.isArray(guardados) && !(await read($, lotesRef)).length) {
      // Olvida los lotes que ya no existen (por ejemplo, de una carpeta temporal).
      const lotes: string[] = []
      for (const x of guardados) if (typeof x === 'string' && (await esLote($, x))) lotes.push(x)
      if (lotes.length !== guardados.length) await $.store.set('lotes', lotes).catch(() => undefined)
      await update($, lotesRef, () => lotes)
      if (!(await read($, loteRef)) && lotes[0]) await update($, loteRef, () => lotes[0])
    }
    firma = ''
    void refrescar($, true).catch(() => undefined)
    $.clock.every(CADA_MS, () => {
      void refrescar($).catch(() => undefined)
    })

    return next(e)
  })

  on('command.run', { command: 'gemini-panel' }, async ($, e) => {
    const arg = e.args.trim()
    if (arg) {
      const ruta = await resolver($, arg)
      if (!(await esLote($, ruta))) {
        return { text: `No encuentro un lote en ${ruta}: le falta prompts.csv.` }
      }
      await elegirLote($, ruta)
    } else {
      await refrescar($, true).catch(() => undefined)
    }
    const fallo = await abrir($, true)
    const lote = await read($, loteRef)
    if (fallo) return { text: `No he podido enseñar el panel: ${fallo}.` }

    return {
      text: lote
        ? `Panel de gemini-imagenes abierto: ${lote}`
        : 'Panel abierto. Aún no hay ningún lote: se llenará en cuanto Claude use la skill gemini-imagenes.',
    }
  })

  // Herramienta para Claude: abrir el panel cuando la persona se lo pide.
  on('tool.run', { tool: 'mcp__gemini-imagenes-panel__abrir_panel' }, async ($, e) => {
    const pedido: Record<string, unknown> = { ...e }
    const carpeta = typeof pedido.carpeta === 'string' ? pedido.carpeta.trim() : ''
    if (carpeta) {
      const ruta = await resolver($, carpeta)
      if (!(await esLote($, ruta))) return { result: `No hay un lote en ${ruta}: le falta prompts.csv.` }
      await elegirLote($, ruta)
    } else {
      await refrescar($, true).catch(() => undefined)
    }
    const fallo = await abrir($, true)
    const lote = (await read($, loteRef)) ?? 'ninguno todavía'
    const estado = await estadoPaneles($)

    return {
      result: fallo
        ? `No se ve: ${fallo}. ${estado}. Lote: ${lote}. Pide a la persona que escriba /gemini-panel: un panel que abre ella se coloca siempre.`
        : `Panel abierto y a la vista (${estado}). Lote: ${lote}.`,
    }
  })

  // Cuando Claude ejecuta gi.py: descubre la carpeta del lote y abre el panel al generar.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const hecho = await next(e)
    const orden = String(e.command ?? '')
    if (!/gi\.py/.test(orden)) return hecho
    try {
      const candidatas: string[] = []
      const salida = typeof hecho.text === 'string' ? hecho.text : ''
      for (const m of salida.matchAll(/^Lote: (.+)$/gm)) candidatas.push((m[1] ?? '').trim())
      const re = /gi\.py['"]?\s+([a-z-]+)\s+("[^"]+"|'[^']+'|[^\s;&|]+)/g
      const subcomandos: string[] = []
      for (const m of orden.matchAll(re)) {
        const [, sub = '', arg = ''] = m
        subcomandos.push(sub)
        if (arg && !arg.startsWith('$')) candidatas.push(arg)
      }
      let ruta: string | null = null
      for (const c of candidatas) {
        const r = await resolver($, c)
        if (await esLote($, r)) {
          ruta = r
          break
        }
      }
      if (ruta && ruta !== (await read($, loteRef))) await elegirLote($, ruta)
      else await refrescar($).catch(() => undefined)
      const genera = subcomandos.some(s => ['preparar', 'siguiente', 'chat-nuevo', 'guardar'].includes(s))
      if (genera && (ruta || (await read($, loteRef)))) await abrir($, false)
    } catch {
      // el panel nunca estorba a Bash
    }

    return hecho
  }).catch(($, e, next) => next(e))

  on('ui.close', { id: PANE }, async ($, e, next) => {
    if (e.origin.kind === 'person') await update($, cerradoRef, () => true)

    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    // Si algo falla al dibujar, el panel lo dice en vez de quedarse vacío.
    const dibujar = async () => {
      const { Box, Text, Progress, Select } = $.ui.resolve(e)
      const datos = await read($, datosRef)
      const lotes = await read($, lotesRef)
      const quieto = await read($, quietoRef)
      const esWidget = e.props.placement === 'widget'

      const etiqueta = (texto: string) => (
        <Text size="caption" color="subtle" weight="medium">
          {texto.toUpperCase()}
        </Text>
      )

      if (!datos) {
        return (
          <Box flexDirection="column" gap="md" padding="sm">
            {etiqueta('Gemini · imágenes')}
            <Box flexDirection="column" gap="xs" borderStyle="round" borderColor="subtle" paddingX="md" paddingY="md">
              <Text size="heading">Sin lote todavía</Text>
              <Text color="subtle">
                El panel se llena solo cuando Claude usa la skill gemini-imagenes. También puedes escribir
                /gemini-panel seguido de la carpeta de un lote.
              </Text>
            </Box>
          </Box>
        )
      }

      const total = datos.items.length
      const listas = datos.items.filter(i => i.estado === 'ok').length
      const problemas = datos.items.filter(i => i.estado === 'error' || i.estado === 'revisar_falla').length
      const pendientes = total - listas
      const pct = total ? Math.floor((listas * 100) / total) : 0
      const media = mediaPorImagen(datos.items)
      const acabado = datos.fase === 'terminado' || pendientes === 0
      const restante = acabado ? 0 : media !== null ? media * pendientes : null
      const fase = FASES[datos.fase] ?? datos.fase
      const marca = datos.fase === 'generando' ? '●' : datos.fase === 'parado' ? '○' : datos.fase === 'terminado' ? '✓' : '·'

      if (esWidget) {
        return (
          <Box flexDirection="column" gap="xs">
            <Text weight="semibold" wrap="end">
              {datos.nombre}
            </Text>
            <Text tabular>
              {pct} % · {listas} de {total} · quedan {duracion(restante)}
            </Text>
            <Progress label="Progreso del lote" value={listas} max={Math.max(total, 1)} color="text" />
            {datos.uso && (
              <Text tabular color="subtle">
                Gemini {fmtPct(datos.uso.pct)} % usado
              </Text>
            )}
          </Box>
        )
      }

      const tarjeta = (hijos: RenderChildren, fuerte = false) => (
        <Box flexDirection="column" gap="xs" borderStyle="round" borderColor={fuerte ? 'text' : 'subtle'} paddingX="md" paddingY="sm">
          {hijos}
        </Box>
      )
      const conSvg = e.surface !== 'terminal'
      // Cabecera
      const cabecera = (
        <Box flexDirection="column" gap="xs">
          {etiqueta('Gemini · imágenes')}
          <Text size="title">{datos.nombre}</Text>
          <Box flexDirection="row" gap="xs" alignItems="center" flexWrap="wrap">
            <Text color={datos.fase === 'generando' ? 'text' : 'subtle'}>{marca}</Text>
            <Text>{fase}</Text>
            <Text color="subtle"> · </Text>
            <Text color="subtle" mono wrap="end">
              {rutaCorta(datos.ruta)}
            </Text>
          </Box>
          {datos.fase === 'parado' && datos.motivo && (
            <Text size="footnote" color="subtle">
              {datos.motivo}
            </Text>
          )}
          {lotes.length > 1 && (
            <Select
              key="lote"
              label="Lote"
              value={datos.ruta}
              options={lotes.map(l => ({ value: l, label: nombreCarpeta(l) }))}
              onSelect={ruta => {
                void elegirLote($, ruta)
              }}
            />
          )}
        </Box>
      )

      // Ancho de dibujo: algo más que el hueco, y el SVG se encoge hasta llenarlo.
      const ancho = Math.max(300, Math.round(e.props.bodyColumns * 6.6))
      const enCursoN = datos.actual && datos.items.some(i => i.id === datos.actual?.id && i.estado !== 'ok') ? 1 : 0
      const pendientesPuros = Math.max(0, pendientes - problemas - enCursoN)
      const barra = (titulo: string, svg: string, alto: number, nativo: { valor: number; max: number; texto: string; color: 'text' | 'subtle' }) => {
        if (!conSvg) {
          return <Progress label={titulo} value={nativo.valor} max={nativo.max} valueText={nativo.texto} color={nativo.color} />
        }
        const { Svg } = $.ui.resolve(e)
        return <Svg source={svg} alt={`${titulo}: ${nativo.texto}`} height={alto} />
      }
      const leyenda = (partes: [string, string, number][]) => (
        <Box flexDirection="row" flexWrap="wrap" columnGap="md" rowGap="xs">
          {partes
            .filter(([, , n]) => n > 0)
            .map(([signo, texto, n]) => (
              <Text size="footnote" color={signo === '■' ? 'text' : 'subtle'} tabular>
                {signo} {n} {texto}
              </Text>
            ))}
        </Box>
      )
      const cifra = (valor: string, nombre: string) => (
        <Box flexDirection="column" minWidth={12}>
          <Text size="caption" color="subtle">
            {nombre}
          </Text>
          <Text size="heading" tabular>
            {valor}
          </Text>
        </Box>
      )

      // Progreso: lo hecho, lo que está en marcha, los problemas y lo pendiente
      const t = Math.max(total, 1)
      const progreso = tarjeta(
        <>
          <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" gap="sm">
            <Text size="title" weight="regular" tabular>
              {pct} %
            </Text>
            <Text color="subtle" tabular>
              {listas} de {total} listas
            </Text>
          </Box>
          {barra(
            'Imágenes',
            svgBarra(ancho, 16, [
              { parte: listas / t, clase: 's1' },
              { parte: enCursoN / t, clase: 's2', late: true },
              { parte: problemas / t, clase: 's3', rayado: true },
            ]),
            22,
            { valor: listas, max: t, texto: `${listas} de ${total} listas`, color: 'text' },
          )}
          {leyenda([
            ['■', 'listas', listas],
            ['▪', 'en marcha', enCursoN],
            ['▨', 'con problemas', problemas],
            ['□', pendientesPuros === 1 ? 'pendiente' : 'pendientes', pendientesPuros],
          ])}
        </>,
      )

      // Tiempo: transcurrido frente a lo que queda, y los segundos de cada imagen
      const ahoraS = (await $.clock.now()) / 1000
      const transcurrido = datos.inicio && !acabado ? Math.max(0, ahoraS - datos.inicio) : null
      const segs = datos.items
        .filter(i => i.estado === 'ok' && i.segundos)
        .sort((a, b) => (a.fecha ?? 0) - (b.fecha ?? 0))
        .map(i => i.segundos as number)
        .slice(-30)
      const parteHecha = transcurrido !== null && restante !== null && transcurrido + restante > 0 ? transcurrido / (transcurrido + restante) : acabado ? 1 : 0
      const tiempo = tarjeta(
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
            {etiqueta('Tiempo')}
            <Text tabular>{acabado ? 'Terminado' : restante === null ? 'calculando…' : `quedan ${duracion(restante)}`}</Text>
          </Box>
          {barra(
            'Tiempo',
            svgBarra(ancho, 10, [
              { parte: parteHecha, clase: 's1' },
              { parte: 1 - parteHecha, clase: 's3' },
            ]),
            16,
            { valor: Math.round(parteHecha * 100), max: 100, texto: restante === null ? 'calculando' : `quedan ${duracion(restante)}`, color: 'subtle' },
          )}
          <Box flexDirection="row" flexWrap="wrap" columnGap="xl" rowGap="sm">
            {transcurrido !== null && cifra(duracion(transcurrido), 'Transcurrido')}
            {cifra(duracion(media), 'Por imagen')}
            {cifra(restante === null ? '—' : duracion(restante), 'Tiempo restante')}
          </Box>
          {conSvg && segs.length >= 2 ? (
            <Box flexDirection="column" gap="xs" marginTop="xs">
              <Text size="caption" color="subtle">
                Segundos por imagen · la última resaltada · media en discontinua
              </Text>
              {barra('Segundos por imagen', svgBarritas(ancho, 56, segs), 56, { valor: 0, max: 1, texto: `${segs.length} imágenes`, color: 'subtle' })}
            </Box>
          ) : null}
        </Box>,
      )

      // Uso de Gemini, como la barra de panel.html: lo usado, lo que gastará el resto del lote y el tope
      let usoBloque = null
      if (datos.uso) {
        const u = datos.uso
        const alto = u.pct >= u.tope - 5
        const futuro = u.coste !== null ? Math.min(100 - u.pct, pendientes * u.coste) : 0
        const partes = [`Se restablece ${u.restablece}`]
        if (u.caben !== null) {
          partes.push(u.caben >= pendientes ? 'caben todas las que faltan' : `caben unas ${u.caben} de las ${pendientes} que faltan`)
        } else partes.push('aún sin medir cuánto gasta cada imagen')
        if (u.t) partes.push(`leído a las ${hora(u.t)}`)
        usoBloque = tarjeta(
          <Box flexDirection="column" gap="xs">
            <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
              {etiqueta('Uso de Gemini')}
              <Text tabular weight={alto ? 'semibold' : 'regular'}>
                {fmtPct(u.pct)} %
              </Text>
            </Box>
            {barra(
              'Uso de Gemini',
              svgBarra(
                ancho,
                14,
                [
                  { parte: u.pct / 100, clase: alto ? 's1' : 's2' },
                  { parte: futuro / 100, clase: 's3', rayado: true },
                ],
                [u.tope / 100],
              ),
              20,
              { valor: Math.min(100, u.pct), max: 100, texto: `${fmtPct(u.pct)} % usado`, color: alto ? 'text' : 'subtle' },
            )}
            {leyenda([
              ['■', '% usado', Math.round(u.pct)],
              ['▨', '% para lo que falta', Math.round(futuro)],
              ['│', '% tope', Math.round(u.tope)],
            ])}
            {u.semanal !== null ? (
              <Box flexDirection="column" gap="xs" marginTop="xs">
                <Box flexDirection="row" justifyContent="space-between" gap="sm">
                  <Text size="caption" color="subtle">
                    Semanal{u.restableceSemanal ? ` · se restablece ${u.restableceSemanal}` : ''}
                  </Text>
                  <Text size="caption" tabular>
                    {fmtPct(u.semanal)} %
                  </Text>
                </Box>
                {barra('Uso semanal', svgBarra(ancho, 6, [{ parte: u.semanal / 100, clase: 's2' }], [u.tope / 100]), 12, {
                  valor: Math.min(100, u.semanal),
                  max: 100,
                  texto: `${fmtPct(u.semanal)} % semanal`,
                  color: 'subtle',
                })}
              </Box>
            ) : null}
            <Text size="footnote" color={alto ? 'text' : 'subtle'} weight={alto ? 'medium' : 'regular'}>
              {partes.join(' · ')}
            </Text>
          </Box>,
          alto,
        )
      }

      // Ahora
      let ahora
      if (datos.actual) {
        let enMarcha
        if (e.surface === 'terminal' || e.surface === 'desktop') {
          const { Client } = $.ui.resolve(e)
          enMarcha = <Client key="reloj" module="./reloj.tsx" props={{ desde: datos.actual.desde }} />
        } else {
          enMarcha = <Text tabular>desde las {hora(datos.actual.desde)}</Text>
        }
        ahora = tarjeta(
          <>
            <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
              {etiqueta('Ahora')}
              <Box flexDirection="row" gap="xs" alignItems="center">
                {enMarcha}
                <Text size="caption" color="subtle">
                  en marcha
                </Text>
              </Box>
            </Box>
            <Text>{datos.actual.prompt}</Text>
            <Text size="caption" color="subtle" mono>
              {datos.actual.id}
              {datos.actual.intento > 1 ? ` · intento ${datos.actual.intento}` : ''}
            </Text>
          </>,
        )
      } else {
        const frase =
          datos.fase === 'terminado'
            ? 'No queda nada por generar.'
            : datos.fase === 'parado'
              ? 'Parado. Vuelve a llamar a Claude para seguir donde lo dejó.'
              : 'Esperando la siguiente imagen.'
        ahora = tarjeta(
          <>
            {etiqueta('Ahora')}
            <Text color="subtle">{frase}</Text>
          </>,
        )
      }

      // Fichas: el tamaño se ajusta al ancho del panel
      const hueco = Math.max(240, e.props.bodyColumns * 6.2 - 32)
      const porFila = Math.max(2, Math.floor((hueco + 8) / (124 + 8)))
      const lado = Math.max(80, Math.min(160, Math.floor((hueco - (porFila - 1) * 8) / porFila)))
      const orden = ordenar(datos)
      const visibles = orden.slice(0, MAX_FICHAS)
      let conImagen = 0
      let pesoImagenes = 0
      const fichas = []
      for (const item of visibles) {
        const enCurso = item.id === datos.actual?.id
        const mini = datos.minis[item.id]
        const signo = enCurso ? '●' : item.estado === 'ok' ? '✓' : item.estado === 'pendiente' ? '○' : '!'
        const estado = enCurso ? 'ahora' : (ESTADOS[item.estado] ?? item.estado)
        if (!conSvg) {
          fichas.push(
            <Box key={`f-${item.id}`} flexDirection="row" gap="xs">
              <Text color={item.estado === 'pendiente' && !enCurso ? 'subtle' : 'text'}>{signo}</Text>
              <Text mono>{item.id}</Text>
              <Text color="subtle">{estado}</Text>
            </Box>,
          )
          continue
        }
        const { Svg } = $.ui.resolve(e)
        let fuente: string | null = null
        if (item.estado === 'ok' && mini !== undefined && conImagen < MAX_MINIS && pesoImagenes < PRESUPUESTO_IMG) {
          fuente = await miniatura($, datos.ruta, item.id, mini, lado)
          if (fuente) {
            conImagen++
            pesoImagenes += fuente.length
          }
        }
        const tipo = enCurso ? 'ahora' : item.estado === 'pendiente' || item.estado === 'ok' ? 'pendiente' : 'error'
        fichas.push(
          <Box key={`f-${item.id}`} flexDirection="column" gap="xs">
            <Svg
              source={fuente ?? svgHueco(enCurso ? 'generando…' : item.id, tipo, lado)}
              alt={fuente ? `Vista previa de ${item.id}` : item.id}
              width={lado}
              height={lado}
            />
            <Text size="caption" color={enCurso || item.estado === 'ok' ? 'text' : 'subtle'} wrap="end">
              {signo} {item.id}
              <Text color="subtle"> · {estado}</Text>
            </Text>
          </Box>,
        )
      }
      const resto = orden.length - visibles.length
      const imagenes = (
        <Box flexDirection="column" gap="sm">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
            {etiqueta('Imágenes')}
            <Text size="caption" color="subtle" tabular>
              {listas} listas · {pendientes} pendientes
            </Text>
          </Box>
          <Box flexDirection={conSvg ? 'row' : 'column'} flexWrap="wrap" gap="sm">
            {fichas}
          </Box>
          {resto > 0 && (
            <Text size="footnote" color="subtle">
              y {resto} más
            </Text>
          )}
        </Box>
      )

      // Actividad
      const eventos = [...datos.eventos].reverse().slice(0, 5)
      const actividad =
        eventos.length > 0 ? (
          <Box flexDirection="column" gap="xs">
            {etiqueta('Actividad')}
            {eventos.map(ev => (
              <Box flexDirection="row" gap="sm">
                <Text size="footnote" mono color="subtle" tabular>
                  {hora(ev.t)}
                </Text>
                <Text
                  size="footnote"
                  color={ev.tipo === 'error' || ev.tipo === 'aviso' ? 'text' : 'subtle'}
                  weight={ev.tipo === 'error' ? 'semibold' : 'regular'}
                >
                  {ev.texto}
                </Text>
              </Box>
            ))}
          </Box>
        ) : null

      return (
        <Box flexDirection="column" gap="lg" padding="sm">
          {cabecera}
          {progreso}
          {tiempo}
          {usoBloque}
          <Box flexDirection="column" gap="xs">
            {ahora}
            {quieto && (
              <Text size="footnote" color="subtle" italic>
                Sin cambios desde hace más de 5 minutos: puede que Claude esté esperando algo de ti.
              </Text>
            )}
          </Box>
          {imagenes}
          {actividad}
        </Box>
      )
    }
    try {
      return await dibujar()
    } catch (err) {
      const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      const { Text } = $.ui.resolve(e)
      return <Text>El panel no se pudo dibujar: {msg}</Text>
    }
  })
}

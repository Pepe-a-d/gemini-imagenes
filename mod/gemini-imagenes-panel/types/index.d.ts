// Contrato del mod gemini-imagenes-panel: lo que guarda en $.state.

/** Una línea de la actividad del lote, tal como la escribe gi.py en estado.json. */
export type GiEvento = { t: number; tipo: string; texto: string }

/** Una imagen del lote: su fila de prompts.csv y su fila de registro.csv. */
export type GiItem = {
  id: string
  prompt: string
  destino: string
  /** ok, pendiente, error o revisar_falla */
  estado: string
  nota: string
  archivo: string
  intentos: number
  /** Segundos que tardó, si gi.py los apuntó. */
  segundos: number | null
  /** Cuándo se guardó, en segundos desde 1970. */
  fecha: number | null
}

/** Una miniatura de .miniaturas/: webp (lo normal) o png (lotes antiguos). */
export type GiMini = { ext: string; mtime: number }

/** Uso de Gemini (estado.json → uso), con lo que calcula el panel igual que gi.py. */
export type GiUso = {
  /** Porcentaje usado de la ventana actual. */
  pct: number
  /** Lo que dice Gemini tras «Se restablece» («a las 11:09»). */
  restablece: string
  semanal: number | null
  restableceSemanal: string
  /** Cuándo se leyó, en segundos desde 1970. */
  t: number | null
  /** Puntos de uso que gasta cada imagen; null si aún no se sabe. */
  coste: number | null
  /** Imágenes que caben antes del tope; null si no se sabe el coste. */
  caben: number | null
  /** Tope de uso del lote (lote.json → uso_max_pct, 95 por defecto). */
  tope: number
}

/** La imagen que se está generando ahora (estado.json → actual). */
export type GiActual = { id: string; prompt: string; desde: number; intento: number }

/** Lo que el panel enseña de un lote, leído de sus archivos. */
export type GiLote = {
  ruta: string
  nombre: string
  /** preparado, generando, parado o terminado */
  fase: string
  motivo: string
  actual: GiActual | null
  /** Último cambio de estado.json, en segundos desde 1970. */
  actualizado: number | null
  /** Cuándo empezó a generar el lote (estado.json → inicio), en segundos desde 1970. */
  inicio: number | null
  items: GiItem[]
  eventos: GiEvento[]
  /** Miniaturas de .miniaturas/: id → su formato y su mtime en ms. */
  minis: Record<string, GiMini>
  /** Última lectura del uso de Gemini; null si aún no se ha mirado. */
  uso: GiUso | null
}

declare module 'claude-code' {
  interface PluginState {
    'gemini-imagenes-panel': {
      /** Carpeta del lote que enseña el panel. */
      lote: Shaped<string | null>
      /** Lotes conocidos, el más reciente primero. */
      lotes: Shaped<string[]>
      /** Lo último leído del lote. */
      datos: Shaped<GiLote | null>
      /** El lote dice «generando» pero lleva más de 5 min sin cambios. */
      quieto: Shaped<boolean>
      /** La persona cerró el panel: no volver a abrirlo solo en esta sesión. */
      cerrado: Shaped<boolean>
    }
  }
}

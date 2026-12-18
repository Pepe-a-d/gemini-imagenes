// Reloj del panel: cuenta el tiempo de la imagen en marcha sin redibujar todo el panel.
import type { ClientModule } from 'claude-code'

type Props = { desde: number }

function duracion(s: number): string {
  const t = Math.max(0, Math.round(s))
  if (t < 60) return `${t} s`
  const m = Math.floor(t / 60)
  const r = t % 60
  if (m < 60) return `${m} min ${String(r).padStart(2, '0')} s`
  return `${Math.floor(m / 60)} h ${m % 60} min`
}

const Reloj: ClientModule<Props, number> = (props, surface) => {
  const { Text } = surface.elements
  if (surface.state === undefined) {
    surface.every(1000, () => surface.setState(Date.now()))
    surface.setState(Date.now())
  }
  const ahora = surface.state ?? Date.now()

  return (
    <Text tabular color="text">
      {duracion(ahora / 1000 - props.desde)}
    </Text>
  )
}

export default Reloj

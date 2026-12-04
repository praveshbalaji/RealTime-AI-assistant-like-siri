import { createServer } from 'http'
import { Server } from 'socket.io'

/**
 * JARVIS metrics mini-service.
 *
 * Listens on port 3003 and emits a fresh metric snapshot every 2s
 * across all five kinds (cpu, memory, network, latency, inference).
 * Each snapshot is a small JSON object the dashboard uses to drive
 * the live HUDDials and the orb's distortion intensity.
 *
 * Frontend connects via:
 *   io('/?XTransformPort=3003')
 */

const httpServer = createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ service: 'jarvis-metrics', ok: true }))
})

const io = new Server(httpServer, {
  path: '/',
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout: 60000,
  pingInterval: 25000,
})

interface MetricDef {
  kind: string
  unit: string
  base: number
  swing: number
}

const METRICS: MetricDef[] = [
  { kind: 'cpu', unit: '%', base: 28, swing: 22 },
  { kind: 'memory', unit: '%', base: 46, swing: 14 },
  { kind: 'network', unit: 'Mb/s', base: 320, swing: 180 },
  { kind: 'latency', unit: 'ms', base: 18, swing: 14 },
  { kind: 'inference', unit: 'ms', base: 240, swing: 120 },
]

const state = new Map<string, number>()
for (const m of METRICS) state.set(m.kind, m.base)

function tick() {
  const t = Date.now() / 1000
  for (const m of METRICS) {
    const noise = (Math.sin(t / 4 + m.kind.length) + Math.cos(t / 7)) / 2
    const next = Math.max(
      0,
      m.base + noise * m.swing + (Math.random() - 0.5) * m.swing * 0.4,
    )
    state.set(m.kind, Number(next.toFixed(2)))
    io.emit('metric', {
      kind: m.kind,
      unit: m.unit,
      value: state.get(m.kind),
      t: new Date().toISOString(),
    })
  }
  io.emit('heartbeat', { t: new Date().toISOString(), clients: io.engine.clientsCount })
}

io.on('connection', (socket) => {
  // Send an initial burst so the new client's charts fill immediately.
  for (const m of METRICS) {
    socket.emit('metric', {
      kind: m.kind,
      unit: m.unit,
      value: state.get(m.kind) ?? m.base,
      t: new Date().toISOString(),
    })
  }
  socket.emit('hello', { service: 'jarvis-metrics', port: 3003 })
})

const PORT = 3003
httpServer.listen(PORT, () => {
  console.log(`[jarvis-metrics] listening on :${PORT}`)
})

setInterval(tick, 2000)

process.on('SIGTERM', () => {
  console.log('[jarvis-metrics] shutting down')
  io.close()
  httpServer.close(() => process.exit(0))
})

process.on('SIGINT', () => {
  console.log('[jarvis-metrics] interrupted')
  io.close()
  httpServer.close(() => process.exit(0))
})

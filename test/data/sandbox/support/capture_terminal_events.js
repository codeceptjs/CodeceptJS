import fs from 'fs'
import event from '../../../../lib/event.js'

export default function (config) {
  const captured = []

  for (const name of ['failed', 'skipped', 'passed']) {
    event.dispatcher.on(event.test[name], test => {
      captured.push({ event: name, title: test?.title ?? null })
    })
  }

  const flush = () => {
    const outPath = config.outputFile || process.env.CAPTURE_OUTPUT
    if (!outPath) return
    fs.writeFileSync(outPath, JSON.stringify(captured, null, 2))
  }

  event.dispatcher.on(event.all.result, flush)
  event.dispatcher.on(event.all.after, flush)
}

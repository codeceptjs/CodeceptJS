import colors from 'chalk'
import fs from 'fs'
import path from 'path'
import output from './output.js'
import store from './store.js'

/**
 * REPL history records REPL commands and stores them in
 * a file (~history) when session ends.
 */
class ReplHistory {
  constructor() {
    this.commands = []
  }

  // The output directory is not known yet when this module is loaded
  get historyFile() {
    return store.outputDir ? path.join(store.outputDir, 'cli-history') : undefined
  }

  push(cmd) {
    this.commands.push(cmd)
  }

  pop() {
    this.commands.pop()
  }

  load() {
    if (!this.historyFile) return
    if (!fs.existsSync(this.historyFile)) {
      return
    }

    const history = fs.readFileSync(this.historyFile, 'utf-8')
    return history
      .split('\n')
      .reverse()
      .filter(line => line.startsWith('I.'))
      .map(line => line.slice(2))
  }

  save() {
    if (!this.historyFile) return
    if (this.commands.length === 0) {
      return
    }

    const commandSnippet = `\n\n<<< Recorded commands on ${new Date()}\n${this.commands.join('\n')}`
    try {
      fs.mkdirSync(path.dirname(this.historyFile), { recursive: true })
      fs.appendFileSync(this.historyFile, commandSnippet)
      output.print(colors.yellow(` Commands have been saved to ${this.historyFile}`))
    } catch (err) {
      // the session has to end even if its commands can't be saved
      output.print(colors.yellow(` Commands have not been saved: ${err.message}`))
    }

    this.commands = []
  }
}

export default new ReplHistory()

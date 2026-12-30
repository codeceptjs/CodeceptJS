import color from 'chalk'
import { pathToFileURL } from 'url'
import Secret, { maskSecret } from '../secret.js'
import { getCurrentTimeout } from '../timeout.js'
import { ucfirst, humanizeString, serializeError } from '../utils.js'
import recordStep from './record.js'
import store from '../store.js'
import { mapTranspiledStackFrame } from '../utils/typescript.js'

const STACK_LINE = 5

/**
 * Each command in test executed through `I.` object is wrapped in Step.
 * Step allows logging executed commands and triggers hook before and after step execution.
 * @param {string} title
 */
class Step {
  constructor(title) {
    /** @member {string} */
    this.title = title
    /** @member {Map<number, number>} */
    this.timeouts = new Map()

    /** @member {Array<*>} */
    this.args = []

    /** @member {Record<string,any>} */
    this.opts = {}
    /** @member {string} */
    this.actor = 'I' // I = actor

    /** @member {string} */
    this.status = 'pending'
    /** @member {string} */
    this.prefix = this.suffix = ''
    /** @member {string} */
    this.comment = ''
    /** @member {any} */
    this.metaStep = undefined
    /** @member {string} */
    this.stack = ''
    /** @member {any} */
    this.element = null
    /** @member {Array<any>} */
    this.elements = []

    // These are part of HelperStep class
    // but left here for types compatibility
    /** @member {any} */
    this.helper = null
    /** @member {string} */
    this.helperMethod = title

    this.startTime = 0
    this.endTime = 0

    this.setTrace()
  }

  /**
   * Alias of `title`, the name of the helper method this step executes
   * @type {string}
   */
  get name() {
    return this.title
  }

  set name(name) {
    this.title = name
  }

  setMetaStep(metaStep) {
    this.metaStep = metaStep
  }

  run() {
    throw new Error('Not implemented')
  }

  addToRecorder(args) {
    return recordStep(this, args)
  }

  /**
   * @returns {number|undefined}
   */
  get timeout() {
    return getCurrentTimeout(this.timeouts)
  }

  /**
   * @param {number} timeout - timeout in milliseconds or 0 if no timeout
   * @param {number} order - order defines the priority of timeout, timeouts set with lower order override those set with higher order.
   *                         When order below 0 value of timeout only override if new value is lower
   */
  setTimeout(timeout, order) {
    this.timeouts.set(order, timeout)
  }

  /** @function */
  setTrace() {
    Error.captureStackTrace(this)
  }

  /** @param {Array<*>} args */
  setArguments(args) {
    this.args = args
  }

  setActor(actor) {
    this.actor = actor || ''
  }

  /** @param {string} status */
  setStatus(status) {
    this.status = status
    if (this.metaStep) {
      this.metaStep.setStatus(status)
    }
  }

  /** @return {string} */
  humanize() {
    return humanizeString(this.title)
  }

  /** @return {string} */
  humanizeArgs() {
    return this.args
      .map(arg => {
        if (arg === null || arg === undefined) {
          return ''
        }
        if (typeof arg === 'string') {
          return `"${arg}"`
        }
        if (Array.isArray(arg)) {
          try {
            return JSON.stringify(arg, maskSecret)
          } catch (err) {
            return `[${arg.map(item => (Array.isArray(item) ? '[...]' : maskSecret('', item)))}]`
          }
        } else if (typeof arg === 'function') {
          return arg.toString()
        } else if (typeof arg === 'undefined') {
          return `${arg}`
        } else if (arg instanceof Secret) {
          return arg.getMasked()
        } else if (arg['~standard']) {
          return `${arg['~standard'].vendor} schema`
        } else if (arg.toString && arg.toString() !== '[object Object]') {
          return arg.toString()
        } else if (typeof arg === 'object') {
          const returnedArg = {}
          for (const [key, value] of Object.entries(arg)) {
            returnedArg[key] = value
            if (value instanceof Secret) returnedArg[key] = value.getMasked()
          }
          return JSON.stringify(returnedArg, maskSecret)
        }
        return arg
      })
      .join(', ')
  }

  /** @return {string} */
  line() {
    const lines = this.stack.split('\n')
    if (lines[STACK_LINE]) {
      let line = lines[STACK_LINE].trim()

      // Map .temp.mjs frames back to the original .ts source position using the
      // inline source map emitted during transpilation (#5772)
      if (line.includes('.temp.mjs')) {
        line = mapTranspiledStackFrame(line) || line
      }

      // Fallback: map .temp.mjs back to original .ts files using container's tsFileMapping
      const fileMapping = store.tsFileMapping
      if (line.includes('.temp.mjs') && fileMapping) {
        for (const [tsFile, mjsFile] of fileMapping.entries()) {
          if (line.includes(mjsFile)) {
            line = line.replace(mjsFile, tsFile)
            break
          }

          const mjsFileUrl = pathToFileURL(mjsFile).href
          if (line.includes(mjsFileUrl)) {
            line = line.replace(mjsFileUrl, pathToFileURL(tsFile).href)
            break
          }
        }
      }

      const codeceptDir = store.codeceptDir || ''
      if (codeceptDir) {
        line = line
          .replace(pathToFileURL(codeceptDir).href, '.')
          .replace(codeceptDir, '.')
      }

      return line.trim()
    }
    return ''
  }

  /** @return {string} */
  toString() {
    return ucfirst(`${this.prefix}${this.actor} ${this.humanize()} ${this.humanizeArgs()}${this.suffix}`).trim()
  }

  /** @return {string} */
  toCliStyled() {
    return `${this.prefix}${this.actor} ${color.italic(this.humanize())} ${color.yellow(this.humanizeArgs())}${this.suffix}`
  }

  /** @return {string} */
  toCode() {
    return `${this.prefix}${this.actor}.${this.title}(${this.humanizeArgs()})${this.suffix}`
  }

  isMetaStep() {
    return this.constructor.name === 'MetaStep'
  }

  get duration() {
    if (!this.startTime || !this.endTime) return 0
    return this.endTime - this.startTime
  }

  simplify() {
    const step = this

    const parent = {}
    if (step.metaStep) {
      parent.title = step.metaStep.actor
    }

    // The helper may still need the options of this step, so do not change them
    const opts = Object.fromEntries(Object.entries(step.opts || {}).filter(([, value]) => !['object', 'function'].includes(typeof value)))

    const args = []
    if (step.args) {
      for (const arg of step.args) {
        // check if arg is a JOI object
        if (arg && typeof arg === 'function') {
          args.push(arg.name)
        } else if (typeof arg == 'string') {
          args.push(arg)
        } else if (arg instanceof Secret) {
          args.push(arg.getMasked())
        } else if (arg && !Array.isArray(arg) && arg.toString && arg.toString() !== '[object Object]') {
          args.push(arg.toString())
        } else if (arg && typeof arg === 'object' && !Array.isArray(arg)) {
          const masked = {}
          for (const [key, value] of Object.entries(arg)) {
            masked[key] = value instanceof Secret ? value.getMasked() : value
          }
          args.push((JSON.stringify(masked, maskSecret) || '').slice(0, 300))
        } else if (arg !== null && arg !== undefined) {
          args.push((JSON.stringify(arg, maskSecret) || '').slice(0, 300))
        }
      }
    }

    const simplified = {
      opts,
      title: step.title,
      args: args,
      humanizedArgs: step.humanizeArgs(),
      status: step.status,
      startTime: step.startTime,
      endTime: step.endTime,
      parent,
    }

    if (step.metaStep && typeof step.metaStep.simplify === 'function') {
      simplified.metaStep = step.metaStep.simplify()
    }

    if (step.element?.preloaded) {
      simplified.element = step.element.toJSON()
    }

    return simplified
  }

  /** @return {boolean} */
  hasBDDAncestor() {
    let hasBDD = false
    let processingStep
    processingStep = this

    while (processingStep.metaStep) {
      if (processingStep.metaStep.actor?.match(/^(Given|When|Then|And|But)/)) {
        hasBDD = true
        break
      } else {
        processingStep = processingStep.metaStep
      }
    }
    return hasBDD
  }
}

export default Step

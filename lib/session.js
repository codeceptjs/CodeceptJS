import recorder from './recorder.js'
import container from './container.js'
import event from './event.js'
import output from './output.js'
import store from './store.js'

const sessionColors = ['cyan', 'blue', 'red', 'magenta', 'yellow']

const savedSessions = Object.create(null)

/**
 * @param {CodeceptJS.LocatorOrString}  sessionName
 * @param {Function | Object<string, *>}  config
 * @param {Function}  [fn]
 * @return {any}
 */
function session(sessionName, config, fn) {
  if (recorder.isStale()) return Promise.resolve()
  if (typeof config === 'function') {
    if (typeof fn === 'function') {
      config = config()
    } else {
      // no config but with function
      fn = config
      config = {}
    }
  }
  // session helpers won't use beforeSuite and afterSuite hooks...
  // restart: false options are not allowed as well
  // but those helpers should be already started so inside listener/helpers.js the `_init` method should already be called

  const helpers = container.helpers()

  if (!savedSessions[sessionName]) {
    for (const helper in helpers) {
      if (!helpers[helper]._session) continue
      savedSessions[sessionName] = {
        start: () => null,
        stop: () => null,
        loadVars: () => null,
        restoreVars: () => null,
        ...(store.dryRun ? {} : helpers[helper]._session()),
      }
      break
    }

    if (!savedSessions[sessionName]) {
      throw new Error('Configured helpers do not support starting sessions. Please use a helper with session support.')
    }

    const closeBrowsers = async () => {
      const session = savedSessions[sessionName]
      if (!session) return
      delete savedSessions[sessionName]
      await session.stop(session.vars)
    }

    event.dispatcher.once(event.test.after, () => {
      recorder.addCleanup(closeBrowsers)
    })

    recorder.add('save vars', async () => {
      savedSessions[sessionName].vars = await savedSessions[sessionName].start(sessionName, config)
    })
  }

  // pick random color
  const color = sessionColors[Object.keys(savedSessions).indexOf(sessionName) % sessionColors.length]

  const addContextToStep = step => {
    step.actor = `${output.colors[color](sessionName)}: I`
  }

  if (!fn) return // no current session steps

  return recorder.add(
    'register session wrapper',
    async () => {
      const session = savedSessions[sessionName]
      if (!session) {
        throw new Error(`Session "${sessionName}" not found. It may have been closed already.`)
      }
      return recorder.session.run(
        `session:${sessionName}`,
        () => {
          event.dispatcher.on(event.step.after, addContextToStep)
          recorder.add('switch to browser', () => session.loadVars(session.vars))
          return fn.apply(null)
        },
        async () => {
          output.stepShift = 0
          event.dispatcher.removeListener(event.step.after, addContextToStep)
          await session.restoreVars()
        },
      )
    },
    false,
    false,
  )
}

export default session

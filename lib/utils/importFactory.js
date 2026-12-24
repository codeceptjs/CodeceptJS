import path from 'path'
import { createRequire } from 'module'
import store from '../store.js'
import { resolveImportModulePath } from '../utils.js'

/**
 * Imports a factory file of the ApiDataFactory and GraphQLDataFactory helpers.
 * The path is relative to the root of the tests, with or without an extension. It can also be a package.
 *
 * @param {string} modulePath
 * @returns {Promise<object>} the default export of the module
 */
export async function importFactory(modulePath) {
  const { resolve } = createRequire(path.join(store.codeceptDir || process.cwd(), 'codecept.conf.js'))
  const isPath = path.isAbsolute(modulePath) || /^\.\.?[\\/]/.test(modulePath)
  const names = isPath ? [modulePath] : [modulePath, `./${modulePath}`]

  let resolvedPath
  for (const name of names.flatMap(name => ['', '.mjs', '.cjs', '.ts'].map(extension => name + extension))) {
    try {
      resolvedPath = resolve(name)
      break
    } catch (err) {
      // try the next name
    }
  }
  if (!resolvedPath && isPath) resolve(modulePath) // throws that the module is not found

  const module = await import(resolveImportModulePath(resolvedPath || modulePath))
  return module.default || module
}

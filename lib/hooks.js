import { isFunction } from './utils.js'
import output from './output.js'

export default async function (hook, stage) {
  if (!hook) return
  if (!isFunction(hook)) {
    throw new Error('CodeceptJS 3 allows bootstrap/teardown hooks only as functions. More info: https://bit.ly/codecept3Up')
  }

  if (stage) output.log(`started ${stage} hook`)
  await hook()
  if (stage) output.log(`finished ${stage} hook`)
}

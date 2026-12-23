import { isMainThread, parentPort } from 'worker_threads'
import Container from './container.js'

const workerObjects = new Map()
const SHARE_EVENT = 'share'

const attachWorkerListeners = workerObj => {
  const { threadId } = workerObj

  workerObj.on('message', messageData => {
    if (messageData?.event === SHARE_EVENT) {
      Container.share(messageData.data)
    }
  })

  workerObj.on('exit', () => {
    workerObjects.delete(threadId)
  })
}

class WorkerStorage {
  /**
   * Registers a worker thread so shared data is broadcast to it and received from it.
   *
   * @api
   * @param {import('worker_threads').Worker} workerObj
   */
  static addWorker(workerObj) {
    workerObjects.set(workerObj.threadId, workerObj)
    attachWorkerListeners(workerObj)
  }

  /**
   * Shares data across the main thread and all active workers.
   *
   * @param {*} data
   */
  static share(data) {
    if (isMainThread) {
      for (const workerObj of workerObjects.values()) {
        workerObj.postMessage({ data })
      }
    } else {
      parentPort?.postMessage({ data, event: SHARE_EVENT })
    }
  }
}

export default WorkerStorage

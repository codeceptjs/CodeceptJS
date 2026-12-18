import assert from 'assert'
import { isInTraffic, createAdvancedTestResults, getTrafficDump, parsePostData } from './utils.js'

function dontSeeTraffic({ name, url }) {
  if (!this.recordedAtLeastOnce) {
    throw new Error('Failure in test automation. You use "I.dontSeeTraffic", but "I.startRecordingTraffic" was never called before.')
  }

  if (!name) {
    throw new Error('Missing required key "name" in object given to "I.dontSeeTraffic".')
  }

  if (!url) {
    throw new Error('Missing required key "url" in object given to "I.dontSeeTraffic".')
  }

  if (isInTraffic.call(this, url)) {
    assert.fail(`Traffic with name "${name}" (URL: "${url}') found, but was not expected to be found.`)
  }
}

async function seeTraffic({ name, url, parameters, requestPostData, timeout = 10 }) {
  if (!name) {
    throw new Error('Missing required key "name" in object given to "I.seeTraffic".')
  }

  if (!url) {
    throw new Error('Missing required key "url" in object given to "I.seeTraffic".')
  }

  if (!this.recordedAtLeastOnce) {
    throw new Error('Failure in test automation. You use "I.seeTraffic", but "I.startRecordingTraffic" was never called before.');
  }

  let result
  for (let i = 0; i <= timeout * 2; i++) {
    if (i > 0) await new Promise(done => setTimeout(done, 1000))
    result = createAdvancedTestResults(url, parameters, this.requests, requestPostData)
    if (result === true) return true
  }

  if (result) {
    assert.fail(`Traffic named "${name}" found correct URL ${url}, BUT the ${result.type} did not match:\n${result.report}`)
  }
  assert.fail(`Traffic named "${name}" not found in recorded traffic within ${timeout} seconds.\n` + `Expected url: ${url}.\n` + `Recorded traffic:\n${getTrafficDump.call(this)}`)
}

async function grabRecordedNetworkTraffics() {
  if (!this.recordedAtLeastOnce) {
    throw new Error('Failure in test automation. You use "I.grabRecordedNetworkTraffics", but "I.startRecordingTraffic" was never called before.');
  }

  const promises = this.requests.map(async request => {
    const resp = await request.response
    const req = {
      url: request.url,
      method: request.method,
      headers: request.requestHeaders,
      postData: parsePostData(request.requestPostData),
    }

    if (!resp) {
      return {
        url: '',
        request: req,
        response: {
          status: '',
          statusText: '',
          body: '',
        },
      }
    }

    let body
    try {
      // There's no 'body' for some requests (redirect etc...)
      body = JSON.parse((await resp.body()).toString())
    } catch (e) {
      // only interested in JSON, not HTML responses.
    }

    return {
      url: resp.url(),
      request: req,
      response: {
        status: resp.status(),
        statusText: resp.statusText(),
        body,
      },
    }
  })
  return Promise.all(promises)
}

function stopRecordingTraffic() {
  // @ts-ignore
  this.page.removeAllListeners('request');
   // @ts-ignore
  this.page.removeAllListeners('requestfinished');
  this.recording = false;
}

function flushNetworkTraffics() {
  this.requests = []
}

function validateBlockResources(blockResources) {
  for (const type of blockResources) {
    if (!['image', 'media', 'font', 'stylesheet'].includes(type)) {
      throw new Error(`Invalid config. Can't block resource type "${type}". Accepted values: image, media, font, stylesheet`)
    }
  }
}

export { dontSeeTraffic, seeTraffic, grabRecordedNetworkTraffics, stopRecordingTraffic, flushNetworkTraffics, validateBlockResources }

import { isDeepStrictEqual } from 'node:util'

function parsePostData(postData) {
  if (typeof postData !== 'string') return postData
  try {
    return JSON.parse(postData)
  } catch (e) {
    return postData
  }
}

const createAdvancedTestResults = (url, parameters, requests, requestPostData) => {
  let mismatch
  for (const request of requests) {
    if (!request.url.match(new RegExp(url))) continue

    if (parameters) {
      const report = allParameterValuePairsMatchExtreme(extractQueryObjects(request.url), parameters)
      if (report !== true) {
        mismatch ??= { type: 'query parameters', report }
        continue
      }
    }

    if (requestPostData) {
      const report = allRequestPostDataValuePairsMatchExtreme(parsePostData(request.requestPostData), requestPostData)
      if (report !== true) {
        mismatch = { type: 'post data', report }
        continue
      }
    }
    return true
  }
  return mismatch
}

const decodeQueryPart = part => {
  try {
    return decodeURIComponent(part)
  } catch (e) {
    return part
  }
}

const extractQueryObjects = url => {
  // Converts the GET parameters of a URL into an array of parameter objects. Each parameter object contains the properties "name" and "value".
  const [address] = url.split('#')
  const queryStart = address.indexOf('?')
  if (queryStart === -1) return []

  return address
    .slice(queryStart + 1)
    .split('&')
    .filter(Boolean)
    .map(parameter => {
      const [name] = parameter.split('=')
      return { name: decodeQueryPart(name), value: decodeQueryPart(parameter.slice(name.length + 1)) }
    })
}

const allParameterValuePairsMatchExtreme = (queryStringObject, advancedExpectedParameterValuePairs) => {
  // More advanced check if all request parameters match with the expectations
  let littleReport = '\nQuery parameters:\n'
  let success = true

  for (const expectedKey in advancedExpectedParameterValuePairs) {
    if (!Object.prototype.hasOwnProperty.call(advancedExpectedParameterValuePairs, expectedKey)) {
      continue
    }
    let parameterFound = false
    const expectedValue = advancedExpectedParameterValuePairs[expectedKey]

    for (const queryParameter of queryStringObject) {
      if (queryParameter.name === expectedKey) {
        parameterFound = true
        if (expectedValue === undefined) {
          littleReport += `   ${expectedKey.padStart(10, ' ')}\n`
        } else if (typeof expectedValue === 'object' && expectedValue.base64) {
          const decodedActualValue = Buffer.from(queryParameter.value, 'base64').toString('utf8')
          if (decodedActualValue === expectedValue.base64) {
            littleReport += `   ${expectedKey.padStart(10, ' ')} = base64(${expectedValue.base64})\n`
          } else {
            littleReport += ` ✖ ${expectedKey.padStart(10, ' ')} = base64(${expectedValue.base64})     -> actual value: "base64(${decodedActualValue})"\n`
            success = false
          }
        } else if (queryParameter.value === expectedValue) {
          littleReport += `   ${expectedKey.padStart(10, ' ')} = ${expectedValue}\n`
        } else {
          littleReport += ` ✖ ${expectedKey.padStart(10, ' ')} = ${expectedValue}      -> actual value: "${queryParameter.value}"\n`
          success = false
        }
      }
    }

    if (parameterFound === false) {
      littleReport += ` ✖ ${expectedKey.padStart(10, ' ')}${expectedValue ? ` = ${JSON.stringify(expectedValue)}` : ''}      -> parameter not found in request\n`
      success = false
    }
  }

  return success ? true : littleReport
}

const allRequestPostDataValuePairsMatchExtreme = (RequestPostDataObject, advancedExpectedRequestPostValuePairs) => {
  // More advanced check if all request post data match with the expectations
  let littleReport = '\nRequest Post Data:\n'
  if (!RequestPostDataObject || typeof RequestPostDataObject !== 'object') return littleReport + 'Request body is missing or not a JSON object'
  let success = true

  for (const expectedKey in advancedExpectedRequestPostValuePairs) {
    if (!Object.prototype.hasOwnProperty.call(advancedExpectedRequestPostValuePairs, expectedKey)) {
      continue
    }
    let keyFound = false
    const expectedValue = advancedExpectedRequestPostValuePairs[expectedKey]

    for (const [key, value] of Object.entries(RequestPostDataObject)) {
      if (key === expectedKey) {
        keyFound = true
        if (expectedValue === undefined) {
          littleReport += `   ${expectedKey.padStart(10, ' ')}\n`
        } else if (expectedValue?.base64) {
          const decodedActualValue = typeof value === 'string' ? Buffer.from(value, 'base64').toString('utf8') : undefined
          if (decodedActualValue === expectedValue.base64) {
            littleReport += `   ${expectedKey.padStart(10, ' ')} = base64(${expectedValue.base64})\n`
          } else {
            littleReport += ` ✖ ${expectedKey.padStart(10, ' ')} = base64(${expectedValue.base64})     -> actual value: "base64(${decodedActualValue})"\n`
            success = false
          }
        } else if (isDeepStrictEqual(value, expectedValue)) {
          littleReport += `   ${expectedKey.padStart(10, ' ')} = ${JSON.stringify(expectedValue)}\n`
        } else {
          littleReport += ` ✖ ${expectedKey.padStart(10, ' ')} = ${JSON.stringify(expectedValue)}      -> actual value: ${JSON.stringify(value)}\n`
          success = false
        }
      }
    }

    if (keyFound === false) {
      littleReport += ` ✖ ${expectedKey.padStart(10, ' ')}${expectedValue ? ` = ${JSON.stringify(expectedValue)}` : ''}      -> key not found in request\n`
      success = false
    }
  }

  return success ? true : littleReport
}

/**
 * Returns all URLs of all network requests recorded so far during execution of test scenario.
 *
 * @return {string} List of URLs recorded as a string, separated by new lines after each URL
 * @private
 */
function getTrafficDump() {
  let dumpedTraffic = ''
  this.requests.forEach(request => {
    dumpedTraffic += `${request.method} - ${request.url}\n`
  })
  return dumpedTraffic
}

/**
 * Checks if URL with parameters is part of network traffic. Returns true or false. Internal method for this helper.
 *
 * @param url URL to look for.
 * @param [parameters] Parameters that this URL needs to contain
 * @return {boolean} Whether or not URL with parameters is part of network traffic.
 * @private
 */
function isInTraffic(url, parameters) {
  return createAdvancedTestResults(url, parameters, this.requests) === true
}

export { createAdvancedTestResults, extractQueryObjects, allParameterValuePairsMatchExtreme, allRequestPostDataValuePairsMatchExtreme, getTrafficDump, isInTraffic, parsePostData }

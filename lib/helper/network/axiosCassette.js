import axios, { AxiosError, AxiosHeaders } from 'axios'
import { headersToArray, headersToObject } from './cassette.js'

function settle(resolve, reject, response) {
  const { validateStatus } = response.config
  if (!response.status || !validateStatus || validateStatus(response.status)) return resolve(response)
  reject(new AxiosError(`Request failed with status code ${response.status}`, response.status >= 400 && response.status < 500 ? AxiosError.ERR_BAD_REQUEST : AxiosError.ERR_BAD_RESPONSE, response.config, response.request, response))
}

function plainHeaders(headers) {
  if (!headers) return {}
  if (typeof headers.toJSON === 'function') return headers.toJSON()
  return { ...headers }
}

function responseBody(data) {
  if (data === undefined || data === null) return ''
  if (typeof data === 'string' || Buffer.isBuffer(data)) return data
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) return data
  return JSON.stringify(data)
}

function requestFor(config) {
  return {
    method: (config.method || 'get').toUpperCase(),
    url: axios.getUri(config),
    headers: headersToArray(plainHeaders(config.headers)),
    postData: typeof config.data === 'string' || Buffer.isBuffer(config.data) ? config.data : undefined,
  }
}

export function useCassetteAdapter(instance, getCassette) {
  const realAdapter = axios.getAdapter(instance.defaults.adapter)

  instance.defaults.adapter = async config => {
    const { cassette, mode } = getCassette() || {}
    if (!cassette || config.responseType === 'stream') return realAdapter(config)
    const request = requestFor(config)
    if (!cassette.matches(request.url)) return realAdapter(config)

    if (mode === 'replay') {
      const entry = cassette.find(request)
      if (!entry) {
        const message = cassette.miss(request)
        throw new AxiosError(message, AxiosError.ERR_NETWORK, config, null)
      }
      const recorded = cassette.responseFor(entry)
      const response = {
        data: config.responseType === 'arraybuffer' ? recorded.body : recorded.body.toString('utf8'),
        status: recorded.status,
        statusText: recorded.statusText,
        headers: AxiosHeaders.from(headersToObject(recorded.headers)),
        config,
        request: {},
      }
      return new Promise((resolve, reject) => settle(resolve, reject, response))
    }

    const store = res => cassette.record(request, { status: res.status, statusText: res.statusText, headers: plainHeaders(res.headers), body: responseBody(res.data) })
    try {
      const res = await realAdapter(config)
      store(res)
      return res
    } catch (err) {
      if (err?.response) store(err.response)
      throw err
    }
  }

  return instance
}

export default useCassetteAdapter

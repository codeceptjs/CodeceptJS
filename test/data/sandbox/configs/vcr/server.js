import http from 'http'
import { WebSocketServer } from 'ws'

const port = Number(process.env.VCR_PORT || 8131)
const label = process.env.VCR_LABEL || 'live'
const items = [`${label} seed`]

const itemsPage = `<!DOCTYPE html>
<html>
<head><title>Items</title></head>
<body>
  <div id="items">loading</div>
  <button id="add">Add</button>
  <script>
    const load = () => fetch('/api/items')
      .then(res => res.json())
      .then(json => { document.getElementById('items').textContent = json.items.join(', ') })
    document.getElementById('add').onclick = () => fetch('/api/items', { method: 'POST' }).then(load)
    load()
  </script>
</body>
</html>`

const socketPage = `<!DOCTYPE html>
<html>
<head><title>Socket</title></head>
<body>
  <div id="text">loading</div>
  <div id="binary">loading</div>
  <button id="ask">Ask</button>
  <div id="answer"></div>
  <script>
    const show = (id, text) => { document.getElementById(id).textContent = text }
    const socket = new WebSocket(location.href.replace('http', 'ws').replace('/socket', '/cable'))
    socket.onmessage = async ({ data }) => {
      if (typeof data !== 'string') return show('binary', await data.text())
      const { type, value } = JSON.parse(data)
      if (type === 'welcome') return socket.send(JSON.stringify({ type: 'subscribe' }))
      show(type, value)
    }
    document.getElementById('ask').onclick = () => socket.send(JSON.stringify({ type: 'ask' }))
  </script>
</body>
</html>`

const page = `<!DOCTYPE html>
<html>
<head><title>VCR</title></head>
<body>
  <h1>VCR</h1>
  <div id="value">loading</div>
  <div id="echo">loading</div>
  <div id="redirected">loading</div>
  <div id="cookie">loading</div>
  <script>
    const show = (id, promise) => promise
      .then(res => res.json())
      .then(json => { document.getElementById(id).textContent = json.value })
      .catch(() => { document.getElementById(id).textContent = 'Request failed' })
    show('value', fetch('/api/value?b=2&a=1'))
    show('echo', fetch('/api/echo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q: 'echoed' }) }))
    show('redirected', fetch('/api/redirect')).then(() => {
      document.getElementById('cookie').textContent = document.cookie.includes('hop=1') ? 'cookie kept' : 'cookie lost'
    })
  </script>
</body>
</html>`

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

const server = http.createServer((req, res) => {
  if (req.method === 'HEAD') {
    res.statusCode = 500
    return res.end()
  }
  let body = ''
  req.on('data', chunk => (body += chunk))
  req.on('end', () => {
    const { pathname } = new URL(req.url, 'http://localhost')
    if (pathname === '/api/value') return json(res, 200, { value: `${label} value` })
    if (pathname === '/api/echo') return json(res, 200, { value: `${label} ${JSON.parse(body || '{}').q}` })
    if (pathname === '/api/redirect') {
      res.writeHead(302, { location: '/api/target', 'set-cookie': 'hop=1; Path=/' })
      return res.end()
    }
    if (pathname === '/api/target') return json(res, 200, { value: `${label} target` })
    if (pathname === '/api/items') {
      if (req.method === 'POST') items.push(`${label} added`)
      return json(res, 200, { items })
    }
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end({ '/items': itemsPage, '/socket': socketPage }[pathname] || page)
  })
})

new WebSocketServer({ server, path: '/cable' }).on('connection', socket => {
  const send = (type, value) => socket.send(JSON.stringify({ type, value }))
  send('welcome')
  socket.on('message', message => {
    if (JSON.parse(message).type === 'ask') return send('answer', `${label} answer`)
    send('text', `${label} text`)
    socket.send(Buffer.from(`${label} bytes`))
  })
})

server.listen(port, '127.0.0.1', () => console.log(`vcr test server on ${port}`))

import Helper from '../../../../../lib/helper.js'

let lastId = 0

class FakeBrowser extends Helper {
  _trackRequests(pageRequests) {
    this._pageRequests = pageRequests
  }

  async _interceptRequests() {}

  click(path, { after = 0, status = 200 } = {}) {
    const id = ++lastId
    setTimeout(() => {
      this._pageRequests.sent(id, { method: 'POST', url: `http://localhost${path}`, headers: {}, body: null })
      this._pageRequests.answered(id, { status, statusText: '', headers: {}, data: async () => '{}' })
    }, after)
  }

  waitSeconds(sec) {
    return new Promise(resolve => setTimeout(resolve, sec * 1000))
  }

  seeNextStep(name) {
    console.log(`executed ${name}`)
  }
}

export default FakeBrowser

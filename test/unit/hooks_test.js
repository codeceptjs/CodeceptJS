import { expect } from 'chai'
import runHook from '../../lib/hooks.js'

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

describe('hooks', () => {
  it('should run a function', async () => {
    let done = false
    await runHook(() => {
      done = true
    })
    expect(done).to.be.true
  })

  it('should await an async function', async () => {
    let done = false
    await runHook(async () => {
      await delay(10)
      done = true
    })
    expect(done).to.be.true
  })

  it('should await the promise of a function', async () => {
    let done = false
    await runHook(() =>
      delay(10).then(() => {
        done = true
      }),
    )
    expect(done).to.be.true
  })

  it('should reject with the error of the promise of a function', async () => {
    let error
    try {
      await runHook(() => delay(10).then(() => Promise.reject(new Error('bootstrap failed'))))
    } catch (err) {
      error = err
    }
    expect(error).to.have.property('message', 'bootstrap failed')
  })

  it('should skip a missing hook', async () => {
    await runHook(undefined)
  })

  it('should reject a hook that is not a function', async () => {
    let error
    try {
      await runHook('./bootstrap.js')
    } catch (err) {
      error = err
    }
    expect(error).to.have.property('message').that.contains('only as functions')
  })
})

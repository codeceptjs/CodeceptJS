export function initialState(limit) {
  return { phase: 'running', attempt: 1, limit, remaining: 10, expired: [] }
}

export const commands = {
  resolve: {
    enabled: state => state.phase === 'running',
    apply: state => {
      state.phase = 'passed'
    },
  },
  reject: {
    enabled: state => state.phase === 'running',
    apply: state => fail(state, 'failed'),
  },
  advance: {
    enabled: state => ['running', 'waiting'].includes(state.phase),
    apply(state, milliseconds) {
      while (milliseconds >= state.remaining) {
        milliseconds -= state.remaining
        advancePhase(state)
        if (state.phase === 'timedOut') return
      }
      state.remaining -= milliseconds
    },
  },
  reset: {
    enabled: state => ['running', 'waiting'].includes(state.phase),
    apply: state => {
      state.phase = 'cancelled'
    },
  },
  release: {
    enabled: state => state.expired.length > 0,
    apply: state => state.expired.shift(),
  },
}

function advancePhase(state) {
  switch (state.phase) {
    case 'waiting':
      state.phase = 'running'
      state.attempt++
      state.remaining = 10
      return
    case 'running':
      state.expired.push(state.attempt)
      fail(state, 'timedOut')
      return
    default:
      throw new Error('Cannot advance ' + state.phase)
  }
}

function fail(state, outcome) {
  state.phase = state.attempt <= state.limit ? 'waiting' : outcome
  state.remaining = 3
}

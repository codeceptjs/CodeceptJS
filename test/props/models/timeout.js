export function startScenario(budget, disabled) {
  return { phase: 'idle', remaining: disabled ? Infinity : budget }
}

export function startStep(state, limit, retries = 0) {
  const duration = limit || Infinity
  const deadline = Math.min(state.remaining, duration * (retries + 1) + retries * 2)
  return { ...state, phase: deadline === Infinity ? 'disabled' : 'running', deadline, duration, elapsed: 0 }
}

export function advance(state, ms) {
  const elapsed = state.elapsed + ms
  if (elapsed >= state.deadline) {
    const outcome = state.deadline === state.remaining ? 'TestTimeoutError' : 'StepTimeoutError'
    return { ...state, phase: 'expired', outcome, elapsed: state.deadline }
  }
  if (state.phase === 'disabled') return { ...state, elapsed }
  const waiting = elapsed % (state.duration + 2) >= state.duration
  return { ...state, elapsed, phase: waiting ? 'waiting' : 'running' }
}

export function settle(state, action) {
  if (state.phase === 'expired') return state
  switch (action) {
    case 'reset':
      return { ...state, phase: 'cancelled' }
    case 'reject':
    case 'resolve':
      return { phase: 'completed', outcome: action === 'reject' ? 'Error' : 'passed', remaining: state.remaining - state.elapsed }
    default:
      throw new Error('Unknown action ' + action)
  }
}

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
  if (elapsed < state.deadline) {
    const waiting = elapsed % (state.duration + 2) >= state.duration
    const phase = state.deadline === Infinity ? 'disabled' : waiting ? 'waiting' : 'running'
    return { ...state, elapsed, phase }
  }
  const outcome = state.deadline === state.remaining ? 'TestTimeoutError' : 'StepTimeoutError'
  return { ...state, phase: 'expired', outcome, elapsed: state.deadline }
}

export function settle(state, action) {
  if (state.phase === 'expired') return state
  if (action === 'reset') return { ...state, phase: 'cancelled' }
  const outcome = action === 'reject' ? 'Error' : 'passed'
  return { phase: 'completed', outcome, remaining: state.remaining - state.elapsed }
}

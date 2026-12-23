export function scopePlan(stack) {
  const sessions = new Set()
  const enter = []
  const leave = []
  for (const name of stack) {
    enter.push('+' + name)
    if (name === 'within') leave.unshift('-within')
    else {
      sessions.add(name)
      leave.unshift('-session')
    }
  }
  return { trace: [...enter, ...leave], sessions: [...sessions] }
}

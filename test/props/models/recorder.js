export const taskCommands = ['sync', 'async', 'throw', 'reject', 'recover']

export function expectedQueue(commands) {
  const trace = []
  let failure
  for (const [id, command] of commands.entries()) {
    if (command === 'recover') {
      if (failure) trace.push(failure)
      failure = undefined
    } else if (!failure) {
      trace.push(id)
      if (command === 'throw' || command === 'reject') failure = 'failure ' + id
    }
  }
  if (failure) trace.push(failure)
  return { trace, running: !failure }
}

export const sessionCommands = ['a', 'b', 'c', 'nest', 'restore', 'reset']

export function nextSessions(stack, command) {
  if (command === 'reset') return []
  if (command === 'restore') return stack.slice(0, -1)
  if (command === 'nest') return [...stack, stack.at(-1) ?? 'a']
  if (command === stack.at(-1)) return stack
  return [...stack, command]
}

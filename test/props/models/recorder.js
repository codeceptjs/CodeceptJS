export const taskCommands = ['sync', 'async', 'throw', 'reject', 'recover']

export function expectedQueue(commands) {
  const trace = []
  let failure
  for (const [id, command] of commands.entries()) {
    if (failure && command !== 'recover') continue
    switch (command) {
      case 'recover':
        if (failure) trace.push(failure)
        failure = undefined
        break
      case 'throw':
      case 'reject':
        trace.push(id)
        failure = 'failure ' + id
        break
      case 'sync':
      case 'async':
        trace.push(id)
        break
    }
  }
  if (failure) trace.push(failure)
  return { trace, running: !failure }
}

export const sessionCommands = ['a', 'b', 'c', 'nest', 'restore', 'reset']

export function nextSessions(stack, command) {
  switch (command) {
    case 'reset':
      return []
    case 'restore':
      return stack.slice(0, -1)
    case 'nest':
      return [...stack, stack.at(-1) ?? 'a']
    default:
      return stack.at(-1) === command ? stack : [...stack, command]
  }
}

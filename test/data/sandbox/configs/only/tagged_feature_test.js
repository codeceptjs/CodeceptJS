Feature.only('Tagged Feature').tag('@slow').tag('important')

Scenario('Scenario of the tagged feature', () => {
  console.log('Tagged feature scenario executed')
})

Feature('Tagged Feature').tag('@fast')

Scenario('Scenario of the other feature', () => {
  console.log('This should not run')
})

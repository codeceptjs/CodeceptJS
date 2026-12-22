import { Heal, ai } from 'codeceptjs'

Heal('ai')
  .priority(10)
  .steps(['click', 'fillField', 'appendField', 'selectOption', 'attachFile', 'checkOption', 'uncheckOption', 'doubleClick'])
  .prepare({ html: ({ I }) => I.grabHTMLFrom('body') })
  .suggest(context => ai.healFailedStep(context))

Heal('clickAndType')
  .priority(1)
  .steps(['fillField', 'appendField'])
  .fix(({ I, step }) => {
    I.click(step.args[0])
    I.wait(1) // to open modal or something
    I.type(step.args[1])
  })

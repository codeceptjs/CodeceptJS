import { Heal } from 'codeceptjs'

Heal('renamed button')
  .steps('click')
  .fix(({ retryStep }) => retryStep('Buy now'))

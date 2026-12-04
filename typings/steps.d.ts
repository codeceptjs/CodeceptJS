import type { StepConfig, StepOptions } from './shared.js'

export type { StepConfig, StepOptions }

declare const step: {
  opts(opts: StepOptions): StepConfig
  timeout(timeout: number): StepConfig
  retry(retry: number): StepConfig
  customMessage(message: string): StepConfig
  stepOpts(opts: StepOptions): StepConfig
  stepTimeout(timeout: number): StepConfig
  stepRetry(retry: number): StepConfig
  stepCustomMessage(message: string): StepConfig
  section(name: string): any
  endSection(): any
  Section(name: string): any
  EndSection(): any
  Given(): any
  When(): any
  Then(): any
}
export default step

export declare const Section: typeof step.Section
export declare const EndSection: typeof step.EndSection

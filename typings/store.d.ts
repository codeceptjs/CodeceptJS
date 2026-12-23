/** State of the current run */
declare const store: {
  /** Root directory of the tests */
  codeceptDir: string | null
  /** Output directory */
  outputDir: string | null
  workerMode: boolean
  /** Run with --debug */
  debugMode: boolean
  /** Snapshot update mode set via CLI (--update-snapshots) */
  updateSnapshots?: boolean | string
  /** Timeouts are enabled */
  timeouts: boolean
  /** Auto-retries of the plugin retryFailedStep are enabled, effects like tryTo disable them */
  autoRetries: boolean
  /** Run with dry-run */
  dryRun: boolean
  /** Feature.only() was used */
  featureOnly: boolean
  /** Scenario.only() was used */
  scenarioOnly: boolean
  /** Configuration of maskSensitiveData */
  maskSensitiveData: boolean | object
  /** Run without globals, tests import everything */
  noGlobals: boolean
  /** Preload the element each acting step targets into step.element, enabled by --debug and --verbose */
  saveStepTargetElement: boolean
  /** The run is paused */
  onPause: boolean
  currentTest: any
  currentStep: any
  currentSuite: any
  /** Locators match only visible elements */
  visibleLocator: boolean
  tsFileMapping: Map<string, string> | null
  /** Sets the directories, they cannot be changed afterwards */
  initialize(opts: { codeceptDir: string; outputDir: string }): void
}
export default store

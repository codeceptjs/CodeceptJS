import fs from 'fs'
import { resolve } from 'path'

const filePath = [resolve('./typings/promiseBasedTypes.d.ts'), resolve('./typings/types.d.ts')]

filePath.forEach(file => {
  fs.readFile(file, 'utf8', (err, data) => {
    if (err) {
      console.error(`Error reading the file: ${err}`)
      return
    }

    const modifiedContent = modifyContent(file.endsWith('promiseBasedTypes.d.ts') ? removeConfigTypes(data) : data)

    // Write the modified content back to the file
    fs.writeFile(file, modifiedContent, 'utf8', err => {
      if (err) {
        console.error(`Error writing to the file: ${err}`)
        return
      }

      console.log(`${file} file is successfully modified and saved.`)
    })
  })
})

// Helper config types are emitted into both files; TypeScript stops honouring `@ts-ignore` once
// eight or more identifiers conflict between two files, so keep them in types.d.ts only.
function removeConfigTypes(content) {
  return content.replace(/(?: {4}\/\*\*(?:(?!\*\/)[\s\S])*?\*\/\n)? {4}type \w+Config = \{\n[\s\S]*?\n {4}\};\n/g, '')
}

function modifyContent(content) {
  const modifiedContent = content
    .replace(/    class MockServer {/, '    // @ts-ignore\n' + '    class MockServer {')
    .replace(/    type MockServerConfig = {/, '    // @ts-ignore\n' + '    type MockServerConfig = {')
    .replace(/    class ExpectHelper {/g, '    // @ts-ignore\n' + '    class ExpectHelper {')
    .replace(/    type PlaywrightConfig = {/, '    // @ts-ignore\n' + '    type PlaywrightConfig = {')
    .replace(/    type PuppeteerConfig = {/, '    // @ts-ignore\n' + '    type PuppeteerConfig = {')
    .replace(/    type RESTConfig = {/, '    // @ts-ignore\n' + '    type RESTConfig = {')
    .replace(/    type WebDriverConfig = {/, '    // @ts-ignore\n' + '    type WebDriverConfig = {')
    .replace(/    type CDPBrowserConfig = {/, '    // @ts-ignore\n' + '    type CDPBrowserConfig = {')
    .replace(/    type ObscuraConfig = {/, '    // @ts-ignore\n' + '    type ObscuraConfig = {')
    .replace(/    type LightpandaConfig = {/, '    // @ts-ignore\n' + '    type LightpandaConfig = {')
    .replace(/    type MoliConfig = {/, '    // @ts-ignore\n' + '    type MoliConfig = {')
    .replace(/    type BloodBrowserConfig = {/, '    // @ts-ignore\n' + '    type BloodBrowserConfig = {')
    .replace(/    type KitesurfConfig = {/, '    // @ts-ignore\n' + '    type KitesurfConfig = {')
    .replace(/( {8}protected _(?:init|before|after|passed|failed|beforeStep|afterStep|beforeSuite|afterSuite|finishTest)\([^)]*\)): void;/g, '$1: void | Promise<void>;')
    // overloads, JSDoc cannot declare them
    // the helper Playwright returns the cookies of Playwright, the other helpers the type Cookie
    .replace(
      /( {4}class Playwright(?:Ts)? \{\n[\s\S]*?\n( {8}))grabCookie\(name\?: string\): Promise<any>;/g,
      '$1grabCookie(): Promise<PlaywrightCookie[]>;\n$2grabCookie(name: string): Promise<PlaywrightCookie | undefined>;',
    )
    .replace(/( {8})grabCookie\(name\?: string\): Promise<any>;/g, '$1grabCookie(): Promise<Cookie[]>;\n$1grabCookie(name: string): Promise<Cookie | undefined>;')
    .replace(
      /( {8})grabElementBoundingRect\(locator: LocatorOrString, elementSize\?: string\): Promise<BoundingRect> \| Promise<number>;/g,
      "$1grabElementBoundingRect(locator: LocatorOrString): Promise<BoundingRect>;\n$1grabElementBoundingRect(locator: LocatorOrString, elementSize: 'x' | 'y' | 'width' | 'height'): Promise<number>;",
    )
    .replace(
      /( {8})executeScript\(fn: string \| \(\(\.\.\.params: any\[\]\) => any\), arg\?: any\): Promise<any>;/g,
      '$1executeScript<T>(fn: () => T | Promise<T>): Promise<T>;\n' +
        '$1executeScript<T, E extends SVGElement | HTMLElement = SVGElement | HTMLElement>(fn: (element: E) => T | Promise<T>, element: WebElement | PlaywrightLocator | PlaywrightElementHandle): Promise<T>;\n' +
        '$1executeScript<A, T>(fn: (arg: A) => T | Promise<T>, arg: A): Promise<T>;\n' +
        '$1executeScript(fn: string, arg?: any): Promise<any>;',
    )
    // Playwright passes the arguments as one array, the other helpers spread them
    .replace(
      /( {4}class Playwright(?:Ts)? \{\n[\s\S]*?\n( {8}))waitForFunction\(fn: string \| \(\(\.\.\.params: any\[\]\) => any\), argsOrSec\?: any\[\] \| number, sec\?: number\): ([^;]+);/g,
      '$1waitForFunction(fn: string | (() => unknown), sec?: number): $3;\n$2waitForFunction<A extends unknown[]>(fn: string | ((args: A) => unknown), args: [...A], sec?: number): $3;',
    )
    // with `A & {}`, TypeScript infers the arguments from the array, not from the parameters of the function
    .replace(
      /( {8})waitForFunction\(fn: string \| \(\(\.\.\.params: any\[\]\) => any\), argsOrSec\?: any\[\] \| number, sec\?: number\): ([^;]+);/g,
      '$1waitForFunction(fn: string | (() => unknown), sec?: number): $2;\n$1waitForFunction<A extends unknown[]>(fn: string | ((...args: A & {}) => unknown), args: [...A], sec?: number): $2;',
    )
  return modifiedContent
}

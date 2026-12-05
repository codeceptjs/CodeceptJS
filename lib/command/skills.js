import { spawnSync } from 'child_process'
import chalk from 'chalk'

import output from '../output.js'

const { print, error } = output

export const SKILLS_REPO = 'codeceptjs/skills'
const SKILLS_PATH = 'plugins/codeceptjs/skills'
const API_URL = `https://api.github.com/repos/${SKILLS_REPO}/contents/${SKILLS_PATH}`
const RAW_ROOT = `https://raw.githubusercontent.com/${SKILLS_REPO}/HEAD`
const RAW_URL = `${RAW_ROOT}/${SKILLS_PATH}`

export default async function (name, skill, options = {}) {
  if (name === 'install') return install(skill, options)
  if (name) return show(name)
  return list()
}

async function list() {
  const names = await fetchSkillNames()
  const skills = await Promise.all(names.map(async name => ({ name, ...parseSkill(await fetchSkill(name)) })))

  print(`CodeceptJS skills from ${chalk.bold(`https://github.com/${SKILLS_REPO}`)}`)
  print()
  for (const skill of skills) {
    print(chalk.bold.green(skill.name))
    if (skill.description) print(chalk.gray(indent(skill.description)))
    print()
  }
  print(`Show a skill:             ${chalk.cyan('npx codeceptjs skills <name>')}`)
  print(`Install to project:       ${chalk.cyan('npx codeceptjs skills install')}`)
  print(`Install for all projects: ${chalk.cyan('npx codeceptjs skills install --global')}`)
}

async function show(name) {
  let content
  try {
    content = await fetchSkill(name)
  } catch (err) {
    const names = await fetchSkillNames().catch(() => [])
    error(`Skill "${name}" not found`)
    if (names.length) print(`Available skills: ${names.join(', ')}`)
    process.exitCode = 1
    return
  }
  const { description, body } = parseSkill(content)
  print(chalk.bold.green(name))
  if (description) print(chalk.gray(description))
  print()
  print(body)
  print()
  print(`Install: ${chalk.cyan(`npx codeceptjs skills install ${name}`)}`)
}

function install(skill, options) {
  const args = ['-y', 'skills', 'add', SKILLS_REPO]
  if (options.global) args.push('-g')
  if (options.agent) args.push('-a', options.agent)
  if (skill) args.push('-s', skill)
  if (options.yes) args.push('-y')

  print(chalk.gray(`npx ${args.slice(1).join(' ')}`))
  const result = spawnSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.error || result.status !== 0) {
    error(`Could not install skills. Run: npx ${args.slice(1).join(' ')}`)
    process.exitCode = result.status || 1
  }
}

async function fetchSkillNames() {
  const res = await fetch(API_URL, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'codeceptjs' } }).catch(() => null)
  if (res?.ok) {
    const entries = await res.json()
    return entries.filter(e => e.type === 'dir').map(e => e.name)
  }
  const readme = await fetch(`${RAW_ROOT}/README.md`).catch(() => null)
  if (!readme?.ok) throw new Error(`Could not fetch skills list from https://github.com/${SKILLS_REPO}`)
  const names = [...(await readme.text()).matchAll(/\[`([\w.-]+)`\]\(\.\/[\w.-]+\/SKILL\.md\)/g)].map(m => m[1])
  return [...new Set(names)]
}

async function fetchSkill(name) {
  if (!/^[\w.-]+$/.test(name)) throw new Error(`Invalid skill name: ${name}`)
  const res = await fetch(`${RAW_URL}/${name}/SKILL.md`)
  if (!res.ok) throw new Error(`Skill "${name}" not found (HTTP ${res.status})`)
  return res.text()
}

export function parseSkill(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) return { description: '', body: content.trim() }
  return { description: parseDescription(match[1]), body: match[2].trim() }
}

function parseDescription(frontmatter) {
  const lines = frontmatter.split(/\r?\n/)
  const idx = lines.findIndex(l => /^description:/.test(l))
  if (idx === -1) return ''
  const value = lines[idx].replace(/^description:\s*/, '')
  if (/^[>|][-+]?$/.test(value)) {
    const block = []
    for (const line of lines.slice(idx + 1)) {
      if (line && !/^\s/.test(line)) break
      block.push(line.trim())
    }
    return value.startsWith('|') ? block.join('\n').trim() : block.join(' ').replace(/\s+/g, ' ').trim()
  }
  if (value.startsWith('"')) {
    try {
      return JSON.parse(value)
    } catch {
      return value.slice(1, -1)
    }
  }
  if (value.startsWith("'")) return value.slice(1, -1).replace(/''/g, "'")
  return value.trim()
}

function indent(text, width = Math.min(process.stdout.columns || 100, 100) - 2) {
  const words = text.split(/\s+/)
  const lines = []
  let line = ''
  for (const word of words) {
    if (line && line.length + word.length + 1 > width) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) lines.push(line)
  return lines.map(l => `  ${l}`).join('\n')
}

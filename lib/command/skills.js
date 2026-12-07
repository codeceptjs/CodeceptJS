import { spawnSync } from 'child_process'

import output from '../output.js'

const { print, error } = output

const SKILLS_REPO = 'codeceptjs/skills'
const SKILLS_CLI = 'skills@1.10.1'
const SKILL_URL = name => `https://raw.githubusercontent.com/${SKILLS_REPO}/HEAD/plugins/codeceptjs/skills/${encodeURIComponent(name)}/SKILL.md`

export default async function (name, skill, options = {}) {
  if (name === 'install') return install(skill, options)
  if (name) return show(name)
  return list()
}

function list() {
  npxSkills(['add', SKILLS_REPO, '--list'])
  print()
  print('Show a skill:             npx codeceptjs skills <name>')
  print('Install to project:       npx codeceptjs skills install')
  print('Install for all projects: npx codeceptjs skills install --global')
}

async function show(name) {
  const res = await fetch(SKILL_URL(name))
  if (!res.ok) {
    error(`Skill "${name}" not found. Run "npx codeceptjs skills" to list available skills.`)
    process.exitCode = 1
    return
  }
  print(await res.text())
  print(`Install: npx codeceptjs skills install ${name}`)
}

function install(skill, options) {
  const args = ['add', SKILLS_REPO]
  if (options.global) args.push('--global')
  if (options.agent) args.push('--agent', options.agent)
  if (skill) args.push('--skill', skill)
  if (options.yes) args.push('--yes')
  npxSkills(args)
}

function npxSkills(args) {
  const result = spawnSync('npx', ['-y', SKILLS_CLI, ...args], { stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.error || result.status !== 0) {
    error(`Command failed: npx ${SKILLS_CLI} ${args.join(' ')}`)
    process.exitCode = result.status || 1
  }
}

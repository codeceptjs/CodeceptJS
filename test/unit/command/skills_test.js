import { expect } from 'chai'
import { parseSkill } from '../../../lib/command/skills.js'

describe('skills command', () => {
  it('parses quoted description', () => {
    const { description, body } = parseSkill('---\nname: a\ndescription: "Use on CI — \\"fix\\" tests"\n---\n\n# Title\n')
    expect(description).to.equal('Use on CI — "fix" tests')
    expect(body).to.equal('# Title')
  })

  it('parses folded description', () => {
    const { description } = parseSkill('---\nname: a\ndescription: >\n  Use when a test\n  needs login.\nother: x\n---\nbody')
    expect(description).to.equal('Use when a test needs login.')
  })

  it('parses plain description', () => {
    expect(parseSkill('---\ndescription: Plain text\n---\nbody').description).to.equal('Plain text')
  })

  it('returns whole content without frontmatter', () => {
    expect(parseSkill('# Only body\n')).to.deep.equal({ description: '', body: '# Only body' })
  })
})

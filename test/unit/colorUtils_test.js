import { expect } from 'chai'
import { convertColorToRGBA } from '../../lib/colorUtils.js'

describe('colorUtils', () => {
  describe('#convertColorToRGBA', () => {
    it('should convert hex colors', () => {
      expect(convertColorToRGBA('#0033FF')).to.equal('rgba(0, 51, 255, 1)')
    })

    it('should convert shorthand hex colors', () => {
      expect(convertColorToRGBA('#03F')).to.equal('rgba(0, 51, 255, 1)')
      expect(convertColorToRGBA('#fff')).to.equal('rgba(255, 255, 255, 1)')
    })

    it('should convert hex colors with an alpha channel', () => {
      expect(convertColorToRGBA('#FF000080')).to.equal('rgba(255, 0, 0, 0.5)')
      expect(convertColorToRGBA('#11223344')).to.equal('rgba(17, 34, 51, 0.267)')
      expect(convertColorToRGBA('#ff000001')).to.equal('rgba(255, 0, 0, 0.004)')
      expect(convertColorToRGBA('#000000ff')).to.equal('rgba(0, 0, 0, 1)')
      expect(convertColorToRGBA('#f008')).to.equal('rgba(255, 0, 0, 0.533)')
      expect(convertColorToRGBA('#0000')).to.equal('rgba(0, 0, 0, 0)')
    })

    it('should convert color names', () => {
      expect(convertColorToRGBA('red')).to.equal('rgba(255, 0, 0, 1)')
      expect(convertColorToRGBA('grey')).to.equal('rgba(128, 128, 128, 1)')
      expect(convertColorToRGBA('lightgray')).to.equal('rgba(211, 211, 211, 1)')
      expect(convertColorToRGBA('DarkSlateGrey')).to.equal('rgba(47, 79, 79, 1)')
    })

    it('should convert mediumpurple and palevioletred to their CSS values', () => {
      expect(convertColorToRGBA('mediumpurple')).to.equal('rgba(147, 112, 219, 1)')
      expect(convertColorToRGBA('palevioletred')).to.equal('rgba(219, 112, 147, 1)')
    })

    it('should convert rgb colors to rgba', () => {
      expect(convertColorToRGBA('rgb(0,51,255)')).to.equal('rgba(0, 51, 255, 1)')
    })
  })
})

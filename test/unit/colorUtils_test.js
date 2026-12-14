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

    it('should convert color names', () => {
      expect(convertColorToRGBA('red')).to.equal('rgba(255, 0, 0, 1)')
      expect(convertColorToRGBA('grey')).to.equal('rgba(128, 128, 128, 1)')
      expect(convertColorToRGBA('lightgray')).to.equal('rgba(211, 211, 211, 1)')
      expect(convertColorToRGBA('DarkSlateGrey')).to.equal('rgba(47, 79, 79, 1)')
    })

    it('should convert rgb colors to rgba', () => {
      expect(convertColorToRGBA('rgb(0,51,255)')).to.equal('rgba(0, 51, 255, 1)')
    })
  })
})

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

    it('should convert rgb percentages to channel values', () => {
      expect(convertColorToRGBA('rgb(100%, 0%, 0%)')).to.equal('rgba(255, 0, 0, 1)')
      expect(convertColorToRGBA('rgb(10%, 20%, 30%)')).to.equal('rgba(26, 51, 77, 1)')
      expect(convertColorToRGBA('rgb(50% 50% 50%)')).to.equal('rgba(128, 128, 128, 1)')
    })

    it('should round and clamp rgb channels', () => {
      expect(convertColorToRGBA('rgb(10.5, 10.4, 10.6)')).to.equal('rgba(11, 10, 11, 1)')
      expect(convertColorToRGBA('rgb(300, -10, 0)')).to.equal('rgba(255, 0, 0, 1)')
    })

    it('should convert the alpha of rgba colors to the value browsers report', () => {
      expect(convertColorToRGBA('rgba(0, 0, 0, 50%)')).to.equal('rgba(0, 0, 0, 0.5)')
      expect(convertColorToRGBA('rgba(0, 0, 0, .5)')).to.equal('rgba(0, 0, 0, 0.5)')
      expect(convertColorToRGBA('rgba(0, 0, 0, 0.50)')).to.equal('rgba(0, 0, 0, 0.5)')
      expect(convertColorToRGBA('rgba(1, 2, 3, 0.3333)')).to.equal('rgba(1, 2, 3, 0.333)')
      expect(convertColorToRGBA('rgba(1, 2, 3, 0.002)')).to.equal('rgba(1, 2, 3, 0.004)')
      expect(convertColorToRGBA('rgba(1, 2, 3, 1.5)')).to.equal('rgba(1, 2, 3, 1)')
      expect(convertColorToRGBA('rgb(255 0 0 / 50%)')).to.equal('rgba(255, 0, 0, 0.5)')
    })
  })
})

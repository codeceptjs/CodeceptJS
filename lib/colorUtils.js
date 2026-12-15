/**
 * Convert a css color name to the hex equivalent
 */
function convertColorNameToHex(color) {
  const colors = {
    aliceblue: '#f0f8ff',
    antiquewhite: '#faebd7',
    aqua: '#00ffff',
    aquamarine: '#7fffd4',
    azure: '#f0ffff',
    beige: '#f5f5dc',
    bisque: '#ffe4c4',
    black: '#000000',
    blanchedalmond: '#ffebcd',
    blue: '#0000ff',
    blueviolet: '#8a2be2',
    brown: '#a52a2a',
    burlywood: '#deb887',
    cadetblue: '#5f9ea0',
    chartreuse: '#7fff00',
    chocolate: '#d2691e',
    coral: '#ff7f50',
    cornflowerblue: '#6495ed',
    cornsilk: '#fff8dc',
    crimson: '#dc143c',
    cyan: '#00ffff',
    darkblue: '#00008b',
    darkcyan: '#008b8b',
    darkgoldenrod: '#b8860b',
    darkgray: '#a9a9a9',
    darkgreen: '#006400',
    darkgrey: '#a9a9a9',
    darkkhaki: '#bdb76b',
    darkmagenta: '#8b008b',
    darkolivegreen: '#556b2f',
    darkorange: '#ff8c00',
    darkorchid: '#9932cc',
    darkred: '#8b0000',
    darksalmon: '#e9967a',
    darkseagreen: '#8fbc8f',
    darkslateblue: '#483d8b',
    darkslategray: '#2f4f4f',
    darkslategrey: '#2f4f4f',
    darkturquoise: '#00ced1',
    darkviolet: '#9400d3',
    deeppink: '#ff1493',
    deepskyblue: '#00bfff',
    dimgray: '#696969',
    dimgrey: '#696969',
    dodgerblue: '#1e90ff',
    firebrick: '#b22222',
    floralwhite: '#fffaf0',
    forestgreen: '#228b22',
    fuchsia: '#ff00ff',
    gainsboro: '#dcdcdc',
    ghostwhite: '#f8f8ff',
    gold: '#ffd700',
    goldenrod: '#daa520',
    gray: '#808080',
    green: '#008000',
    greenyellow: '#adff2f',
    grey: '#808080',
    honeydew: '#f0fff0',
    hotpink: '#ff69b4',
    indianred: '#cd5c5c',
    indigo: '#4b0082',
    ivory: '#fffff0',
    khaki: '#f0e68c',
    lavender: '#e6e6fa',
    lavenderblush: '#fff0f5',
    lawngreen: '#7cfc00',
    lemonchiffon: '#fffacd',
    lightblue: '#add8e6',
    lightcoral: '#f08080',
    lightcyan: '#e0ffff',
    lightgoldenrodyellow: '#fafad2',
    lightgray: '#d3d3d3',
    lightgrey: '#d3d3d3',
    lightgreen: '#90ee90',
    lightpink: '#ffb6c1',
    lightsalmon: '#ffa07a',
    lightseagreen: '#20b2aa',
    lightskyblue: '#87cefa',
    lightslategray: '#778899',
    lightslategrey: '#778899',
    lightsteelblue: '#b0c4de',
    lightyellow: '#ffffe0',
    lime: '#00ff00',
    limegreen: '#32cd32',
    linen: '#faf0e6',
    magenta: '#ff00ff',
    maroon: '#800000',
    mediumaquamarine: '#66cdaa',
    mediumblue: '#0000cd',
    mediumorchid: '#ba55d3',
    mediumpurple: '#9370db',
    mediumseagreen: '#3cb371',
    mediumslateblue: '#7b68ee',
    mediumspringgreen: '#00fa9a',
    mediumturquoise: '#48d1cc',
    mediumvioletred: '#c71585',
    midnightblue: '#191970',
    mintcream: '#f5fffa',
    mistyrose: '#ffe4e1',
    moccasin: '#ffe4b5',
    navajowhite: '#ffdead',
    navy: '#000080',
    oldlace: '#fdf5e6',
    olive: '#808000',
    olivedrab: '#6b8e23',
    orange: '#ffa500',
    orangered: '#ff4500',
    orchid: '#da70d6',
    palegoldenrod: '#eee8aa',
    palegreen: '#98fb98',
    paleturquoise: '#afeeee',
    palevioletred: '#db7093',
    papayawhip: '#ffefd5',
    peachpuff: '#ffdab9',
    peru: '#cd853f',
    pink: '#ffc0cb',
    plum: '#dda0dd',
    powderblue: '#b0e0e6',
    purple: '#800080',
    rebeccapurple: '#663399',
    red: '#ff0000',
    rosybrown: '#bc8f8f',
    royalblue: '#4169e1',
    saddlebrown: '#8b4513',
    salmon: '#fa8072',
    sandybrown: '#f4a460',
    seagreen: '#2e8b57',
    seashell: '#fff5ee',
    sienna: '#a0522d',
    silver: '#c0c0c0',
    skyblue: '#87ceeb',
    slateblue: '#6a5acd',
    slategray: '#708090',
    slategrey: '#708090',
    snow: '#fffafa',
    springgreen: '#00ff7f',
    steelblue: '#4682b4',
    tan: '#d2b48c',
    teal: '#008080',
    thistle: '#d8bfd8',
    tomato: '#ff6347',
    turquoise: '#40e0d0',
    violet: '#ee82ee',
    wheat: '#f5deb3',
    white: '#ffffff',
    whitesmoke: '#f5f5f5',
    yellow: '#ffff00',
    yellowgreen: '#9acd32',
  }

  const cColor = `${color}`.toLowerCase()
  if (typeof colors[cColor] !== 'undefined') {
    return colors[cColor]
  }

  return color
}

function convertAlphaByteToNumber(alpha) {
  const rounded = Math.round((alpha / 255) * 100) / 100
  if (Math.round(rounded * 255) === alpha) {
    return rounded
  }
  return Math.round((alpha / 255) * 1000) / 1000
}

function convertRgbChannel(channel) {
  const value = channel.endsWith('%') ? (parseFloat(channel) * 255) / 100 : parseFloat(channel)
  return Math.min(255, Math.max(0, Math.round(value)))
}

function convertAlphaChannel(alpha) {
  const value = alpha.endsWith('%') ? parseFloat(alpha) / 100 : parseFloat(alpha)
  return convertAlphaByteToNumber(Math.round(Math.min(1, Math.max(0, value)) * 255))
}

/**
 * Convert a CSS hex color code (#00EE00 or #00EE0080) to rgba() format
 * @param {string} hex hex color code (#00EE00). Short form is also accepted i.e. #03F for #0033FF and #03F8 for #0033FF88)
 */
function convertHexColorToRgba(hex) {
  // Expand shorthand form (e.g. "#03F") to full form (e.g. "#0033FF")
  const shorthandRegex = /^#([a-f\d])([a-f\d])([a-f\d])([a-f\d])?$/i
  const hexFull = `${hex}`.replace(shorthandRegex, (m, r, g, b, a = '') => {
    return '#' + r + r + g + g + b + b + a + a
  })

  const result = /^#([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})?$/i.exec(hexFull)
  if (!result) {
    // Return untouched if not a hex code
    return hex
  }

  const r = parseInt(result[1], 16)
  const g = parseInt(result[2], 16)
  const b = parseInt(result[3], 16)
  const a = result[4] === undefined ? 1 : convertAlphaByteToNumber(parseInt(result[4], 16))

  return `rgba(${r}, ${g}, ${b}, ${a})`
}

/**
 * Convert a colour to a normalised RGBA format
 * Required due to the different color formats
 * returned by different web drivers.
 *
 * Examples:
 * rgb(85,0,0) => rgba(85, 0, 0, 1)
 *
 * @param {string} color Color as a string, i.e. rgb(85,0,0)
 */
function convertColorToRGBA(color) {
  const cstr = `${color}`.toLowerCase().trim() || ''

  if (cstr === 'transparent') {
    return 'rgba(0, 0, 0, 0)'
  }

  if (!/^rgba?\(.+?\)$/.test(cstr)) {
    // Convert both color names and hex colors to rgba
    const hexColor = convertColorNameToHex(color)
    return convertHexColorToRgba(hexColor)
  }

  // Convert rgb to rgba
  const channels = cstr.match(/[\-0-9.]+%?/g) || []
  const rgb = channels.slice(0, 3).map(convertRgbChannel)

  switch (channels.length) {
    case 3:
      // Convert rgb to rgba
      return `rgba(${rgb.join(', ')}, 1)`

    case 4:
      // Format rgba
      return `rgba(${rgb.join(', ')}, ${convertAlphaChannel(channels[3])})`

    default:
      // Unexpected color format. Leave it untouched (let the user handle it)
      return color
  }
}

/**
 * Test if the given css property name is one that holds color information
 *
 * @param {string} prop CSS Property name
 */
function isColorProperty(prop) {
  return (
    [
      'color',
      'background',
      'backgroundColor',
      'background-color',
      'borderColor',
      'border-color',
      'borderBottomColor',
      'border-bottom-color',
      'borderLeftColor',
      'border-left-color',
      'borderRightColor',
      'borderTopColor',
      'caretColor',
      'columnRuleColor',
      'outlineColor',
      'textDecorationColor',
      'border-right-color',
      'border-top-color',
      'caret-color',
      'column-rule-color',
      'outline-color',
      'text-decoration-color',
      'fill',
      'stroke',
      'accentColor',
      'accent-color',
      'floodColor',
      'flood-color',
      'lightingColor',
      'lighting-color',
      'stopColor',
      'stop-color',
      'textEmphasisColor',
      'text-emphasis-color',
    ].indexOf(prop) > -1
  )
}

export { isColorProperty, convertColorToRGBA, convertColorNameToHex }

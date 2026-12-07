/**
 * 运行时主题调色器
 * - 当前页首图/背景图：Canvas 低分辨率取色，生成主色、辅色与互补反色
 * - 首页文章封面：逐图生成局部强调色
 * - 失败时回退到后台配置或风格包 manifest palette
 */
;(function () {
  'use strict'

  var root = document.documentElement
  var runtime = window.__RT_CONFIG__ || {}
  var config = runtime.theme || {}
  var currentPalette = null

  function clamp (value, min, max) {
    return Math.min(max, Math.max(min, value))
  }

  function parseHex (value, fallback) {
    var color = String(value || '')
    var match = /^#([0-9a-f]{6})$/i.exec(color)
    if (!match) return parseHex(fallback || '#3a3a3a')
    var number = parseInt(match[1], 16)
    return { r: number >> 16, g: (number >> 8) & 255, b: number & 255 }
  }

  function toHex (rgb) {
    return '#' + [rgb.r, rgb.g, rgb.b].map(function (value) {
      return Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0')
    }).join('').toUpperCase()
  }

  function rgbToHsl (rgb) {
    var r = rgb.r / 255
    var g = rgb.g / 255
    var b = rgb.b / 255
    var max = Math.max(r, g, b)
    var min = Math.min(r, g, b)
    var h = 0
    var l = (max + min) / 2
    var s = 0
    var delta = max - min
    if (delta) {
      s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min)
      if (max === r) h = ((g - b) / delta + (g < b ? 6 : 0)) / 6
      else if (max === g) h = ((b - r) / delta + 2) / 6
      else h = ((r - g) / delta + 4) / 6
    }
    return { h: h, s: s, l: l }
  }

  function hslToRgb (hsl) {
    var h = (hsl.h + 1) % 1
    var s = clamp(hsl.s, 0, 1)
    var l = clamp(hsl.l, 0, 1)
    if (!s) {
      var gray = Math.round(l * 255)
      return { r: gray, g: gray, b: gray }
    }
    function hue2rgb (p, q, t) {
      if (t < 0) t += 1
      if (t > 1) t -= 1
      if (t < 1 / 6) return p + (q - p) * 6 * t
      if (t < 1 / 2) return q
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
      return p
    }
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s
    var p = 2 * l - q
    return {
      r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
      g: Math.round(hue2rgb(p, q, h) * 255),
      b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
    }
  }

  function readableAccent (rgb, lightness, isDark) {
    var hsl = rgbToHsl(rgb)
    // 近中性色（黑白水墨灰阶）保持纯中性灰，亮色保留深墨色、暗色提亮保证可读性
    if (hsl.s < 0.14) {
      hsl.s = 0
      hsl.l = isDark
        ? clamp(Math.max(hsl.l, 0.72), 0.72, 0.88)
        : clamp(hsl.l, 0.12, lightness || 0.44)
    } else {
      hsl.s = clamp(Math.max(hsl.s, 0.42), 0.42, 0.88)
      hsl.l = clamp(hsl.l, lightness || 0.44, 0.68)
    }
    return hslToRgb(hsl)
  }

  function relativeLuminance (rgb) {
    function channel (value) {
      value /= 255
      return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b)
  }

  function foregroundFor (rgb) {
    return relativeLuminance(rgb) > 0.46 ? '#07111D' : '#FFFFFF'
  }

  function shiftLightness (rgb, amount) {
    var hsl = rgbToHsl(rgb)
    hsl.l = clamp(hsl.l + amount, 0.18, 0.82)
    return hslToRgb(hsl)
  }

  function complement (rgb) {
    var hsl = rgbToHsl(rgb)
    hsl.h = (hsl.h + 0.5) % 1
    hsl.s = clamp(Math.max(hsl.s, 0.62), 0.62, 0.9)
    hsl.l = 0.6
    return hslToRgb(hsl)
  }

  function paletteFromConfig () {
    var style = config.stylePalette || {}
    var useStyle = config.paletteMode === 'style' && style.primary && style.accent
    // 风格包色优先作回退，避免默认落到 Butterfly 蓝 #49B1F5
    var fallbackPrimary = style.primary || config.primary || '#1f1f1f'
    var fallbackAccent = style.accent || config.accent || '#595959'
    var fallbackInverse = style.inverse || config.inverse || '#2c2c2c'
    return {
      primary: parseHex(useStyle ? style.primary : config.primary, fallbackPrimary),
      accent: parseHex(useStyle ? style.accent : config.accent, fallbackAccent),
      inverse: parseHex(useStyle && style.inverse ? style.inverse : config.inverse, fallbackInverse)
    }
  }

  function setColorToken (name, rgb) {
    root.style.setProperty(name, toHex(rgb))
    root.style.setProperty(name + '-rgb', rgb.r + ', ' + rgb.g + ', ' + rgb.b)
  }

  function applyPalette (palette, source) {
    var dark = root.getAttribute('data-theme') === 'dark'
    var primary = readableAccent(palette.primary, dark ? 0.82 : 0.43, dark)
    var accent = readableAccent(palette.accent, dark ? 0.78 : 0.45, dark)
    var inverse = readableAccent(palette.inverse || complement(primary), dark ? 0.85 : 0.47, dark)
    currentPalette = { primary: primary, accent: accent, inverse: inverse, source: source }

    setColorToken('--rt-primary', primary)
    setColorToken('--rt-accent', accent)
    setColorToken('--rt-inverse', inverse)
    root.style.setProperty('--rt-primary-hover', toHex(shiftLightness(primary, dark ? 0.08 : 0.07)))
    root.style.setProperty('--rt-primary-active', toHex(shiftLightness(primary, -0.08)))
    root.style.setProperty('--rt-primary-soft', 'rgba(' + primary.r + ', ' + primary.g + ', ' + primary.b + ', .14)')
    root.style.setProperty('--rt-primary-soft-strong', 'rgba(' + primary.r + ', ' + primary.g + ', ' + primary.b + ', .24)')
    root.style.setProperty('--rt-primary-border', 'rgba(' + primary.r + ', ' + primary.g + ', ' + primary.b + ', .46)')
    root.style.setProperty('--rt-on-primary', foregroundFor(primary))
    root.style.setProperty('--rt-on-accent', foregroundFor(accent))
    root.style.setProperty('--rt-on-inverse', foregroundFor(inverse))
    root.style.setProperty('--rt-header-overlay-opacity', String(clamp(Number(config.headerOverlay) || 0.34, 0, 0.8)))

    if (config.syncButtons !== false) {
      if (dark) {
        // 暗色下保持高对比炭黑按钮底色与浅色图标，避免浅灰底配深黑字反差刺眼
        var isNeutral = rgbToHsl(primary).s < 0.14
        root.style.setProperty('--btn-bg', isNeutral ? '#242629' : '#22252A')
        root.style.setProperty('--btn-hover-color', isNeutral ? '#36393F' : toHex(shiftLightness(primary, -0.18)))
        root.style.setProperty('--btn-color', '#EDEDED')
      } else {
        root.style.setProperty('--btn-bg', toHex(primary))
        root.style.setProperty('--btn-hover-color', toHex(accent))
        root.style.setProperty('--btn-color', foregroundFor(primary))
      }
    }
    if (config.syncScrollbar !== false) root.style.setProperty('--scrollbar-color', toHex(primary))
    if (config.syncSelection !== false) root.style.setProperty('--rt-selection-bg', toHex(primary))
    if (config.syncLinks !== false) {
      root.style.setProperty('--rt-link', toHex(primary))
      root.style.setProperty('--rt-link-hover', toHex(inverse))
    }
    // 搜索弹窗 / 伪元素 hover / 默认高亮：与主色同步
    root.style.setProperty('--search-accent', toHex(primary))
    root.style.setProperty('--pseudo-hover', toHex(accent))
    root.style.setProperty('--default-bg-color', toHex(primary))
    root.style.setProperty('--rt-mark-bg', 'rgba(' + primary.r + ', ' + primary.g + ', ' + primary.b + ', .18)')
    root.style.setProperty('--rt-focus-ring', '0 0 0 3px rgba(' + primary.r + ', ' + primary.g + ', ' + primary.b + ', .25)')
    root.dataset.rtPalette = source

    var themeMeta = document.querySelector('meta[name="theme-color"]')
    if (themeMeta) themeMeta.setAttribute('content', dark ? '#0F1012' : toHex(primary))
    try {
      window.dispatchEvent(new CustomEvent('rt:palette', { detail: currentPalette }))
    } catch (e) {}
  }

  function colorDistance (a, b) {
    var dr = a.r - b.r
    var dg = a.g - b.g
    var db = a.b - b.b
    return Math.sqrt(dr * dr + dg * dg + db * db)
  }

  function extractPalette (image) {
    var canvas = document.createElement('canvas')
    var size = 56
    canvas.width = size
    canvas.height = size
    var context = canvas.getContext('2d', { willReadFrequently: true })
    context.drawImage(image, 0, 0, size, size)
    var pixels = context.getImageData(0, 0, size, size).data
    var bins = {}
    for (var i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 180) continue
      var rgb = { r: pixels[i], g: pixels[i + 1], b: pixels[i + 2] }
      var hsl = rgbToHsl(rgb)
      if (hsl.l < 0.055 || hsl.l > 0.94 || hsl.s < 0.1) continue
      var quantized = {
        r: Math.min(255, Math.round(rgb.r / 32) * 32),
        g: Math.min(255, Math.round(rgb.g / 32) * 32),
        b: Math.min(255, Math.round(rgb.b / 32) * 32)
      }
      var key = quantized.r + ',' + quantized.g + ',' + quantized.b
      var weight = 0.25 + hsl.s * 1.5 + (1 - Math.abs(hsl.l - 0.52)) * 0.8
      if (!bins[key]) bins[key] = { r: 0, g: 0, b: 0, score: 0 }
      bins[key].r += rgb.r * weight
      bins[key].g += rgb.g * weight
      bins[key].b += rgb.b * weight
      bins[key].score += weight
    }
    var ranked = Object.keys(bins).map(function (key) {
      var bin = bins[key]
      return {
        rgb: { r: bin.r / bin.score, g: bin.g / bin.score, b: bin.b / bin.score },
        score: bin.score
      }
    })
      .sort(function (a, b) { return b.score - a.score })
    if (!ranked.length) throw new Error('no usable colors')
    var primary = ranked[0].rgb
    var accent = primary
    for (var j = 1; j < ranked.length; j++) {
      if (colorDistance(primary, ranked[j].rgb) > 86) {
        accent = ranked[j].rgb
        break
      }
    }
    return { primary: primary, accent: accent, inverse: complement(primary) }
  }

  function cacheKey (url) {
    var hash = 0
    for (var i = 0; i < url.length; i++) hash = ((hash << 5) - hash + url.charCodeAt(i)) | 0
    return 'rt_palette_' + Math.abs(hash)
  }

  function loadPalette (url) {
    return new Promise(function (resolve, reject) {
      var key = cacheKey(url)
      if (config.cachePalette !== false) {
        try {
          var cached = JSON.parse(sessionStorage.getItem(key))
          if (cached && cached.primary && cached.accent) return resolve(cached)
        } catch (e) {}
      }
      var image = new Image()
      var absolute = new URL(url, location.href)
      if (absolute.origin !== location.origin) image.crossOrigin = 'anonymous'
      image.decoding = 'async'
      image.onload = function () {
        try {
          var palette = extractPalette(image)
          if (config.cachePalette !== false) {
            try {
              sessionStorage.setItem(key, JSON.stringify(palette))
            } catch (e) {}
          }
          resolve(palette)
        } catch (error) {
          reject(error)
        }
      }
      image.onerror = reject
      image.src = absolute.href
    })
  }

  function backgroundUrl (element) {
    if (!element) return ''
    var value = getComputedStyle(element).backgroundImage || ''
    var match = /url\((['"]?)(.*?)\1\)/.exec(value)
    return match ? match[2] : ''
  }

  function pageImageUrl () {
    return backgroundUrl(document.getElementById('page-header')) ||
      backgroundUrl(document.getElementById('web_bg'))
  }

  function applyCardPalettes () {
    if (config.cardPalette === false) return
    var cards = document.querySelectorAll('.recent-post-item')
    Array.prototype.forEach.call(cards, function (card) {
      if (card.dataset.rtPaletteReady) return
      var image = card.querySelector('.post_cover img, .post-bg img, img.post_cover')
      if (!image) return
      var run = function () {
        var url = image.currentSrc || image.src
        if (!url) return
        card.dataset.rtPaletteReady = 'pending'
        loadPalette(url).then(function (palette) {
          var primary = readableAccent(palette.primary, 0.44)
          var inverse = readableAccent(palette.inverse, 0.49)
          card.style.setProperty('--rt-card-primary', toHex(primary))
          card.style.setProperty('--rt-card-inverse', toHex(inverse))
          card.dataset.rtPaletteReady = 'true'
        }).catch(function () { card.dataset.rtPaletteReady = 'failed' })
      }
      if (image.complete && image.naturalWidth) run()
      else image.addEventListener('load', run, { once: true })
    })
  }

  function initPalette () {
    var fallback = paletteFromConfig()
    var mode = config.paletteMode || 'style'
    applyPalette(fallback, mode === 'style' ? 'style' : 'config')
    // 仅 image 模式从当前页背景实时取色；style/custom 严格用配置/风格包色
    if (mode === 'image') {
      var url = pageImageUrl()
      if (url) {
        loadPalette(url).then(function (palette) {
          applyPalette(palette, 'image')
        }).catch(function () {})
      }
    }
    if (mode !== 'style') applyCardPalettes()
    else if (config.cardPalette === true) applyCardPalettes()
  }

  var themeObserver = new MutationObserver(function (records) {
    var changed = records.some(function (record) { return record.attributeName === 'data-theme' })
    if (changed && currentPalette) applyPalette(currentPalette, currentPalette.source)
  })
  themeObserver.observe(root, { attributes: true, attributeFilter: ['data-theme'] })

  document.addEventListener('pjax:complete', initPalette)
  document.addEventListener('pjax:success', initPalette)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPalette)
  else initPalette()
})()

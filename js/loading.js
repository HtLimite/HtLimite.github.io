/**
 * 加载进度（全屏数字 + 顶部条）
 *
 * 模型（诚实版）：
 * - real：真实事件推进（DOM / 资源 / 图片 / window / pjax:complete）
 * - display：展示值，只增不减；未完成时追 real，可带轻微「防卡死」爬升
 * - 一旦 finish（页面真的好了）：快速冲到 100% 并收起，不再匀速假爬
 *
 * PJAX 软导航：请求开始抬一截 → 等待期间缓慢逼近上限（不装成精确字节）→ 完成瞬间收尾
 */
;(function () {
  'use strict'

  var runtime = window.__RT_CONFIG__ || {}
  var config = runtime.loading || {}
  var early = window.__RT_LOAD__ || { start: performance.now(), show: false, type: 'navigate', progress: 0 }
  var root = document.documentElement
  var loader = document.getElementById('rt-loader')
  var bar = document.getElementById('loading-bar')
  var barProgress = bar && bar.querySelector('.loading-bar-progress')
  var ring = loader && loader.querySelector('.rt-ring-fg')
  var percentEl = loader && loader.querySelector('.rt-loader-percent')
  var meterFill = loader && loader.querySelector('.rt-loader-meter-fill')
  var messageEl = loader && loader.querySelector('.rt-loader-text')
  var messages = Array.isArray(config.messages) && config.messages.length
    ? config.messages.map(function (m) { return String(m) }).filter(Boolean)
    : ['正在连接云端…', '整理文章记忆…', '唤醒页面精灵…', '即将就绪…', '欢迎回来 ✨']
  var stageCount = Math.max(1, messages.length)
  var circumference = 339.292
  var start = early.start || performance.now()
  var maxDuration = Math.max(1200, Number(config.maxDuration) || 8000)

  // 全屏：至少从 3% 起跳，避免一直显示 0%
  var real = clamp01(Number(early.progress) || 0)
  if (early.show && real < 0.03) real = 0.03
  var display = real
  var displayPercent = -1
  var stageIndex = -1
  var done = false
  var finishing = false
  var snapFinish = false // 完成时快速收尾（顶栏 / 软导航）
  var finishAt = 0 // finish 调用时刻，用于 minDuration
  var raf = 0
  var hardTimeout = 0
  var observer = null
  var imageTotal = 0
  var imageDone = 0
  var barShown = false
  var lastTs = 0
  var softNav = false
  var softHardTimeout = 0
  var minDuration = Math.max(0, Number(config.minDuration) || 0)
  if (early.show) minDuration = Math.min(minDuration, 480)

  if (!loader || config.enable === false) {
    root.classList.remove('rt-show-loader')
    root.classList.add('rt-skip-loader')
  }
  if (loader) loader.setAttribute('aria-hidden', early.show ? 'false' : 'true')
  if (early) early.owned = true
  if (early.show && bar) {
    bar.classList.remove('is-active')
    barShown = false
    root.classList.remove('rt-topbar-loading')
  } else if (bar && (early.topbar || root.classList.contains('rt-topbar-loading'))) {
    bar.classList.add('is-active')
    barShown = true
  }

  function clamp01 (n) {
    n = Number(n) || 0
    if (n < 0) return 0
    if (n > 1) return 1
    return n
  }

  function stageFor (progress) {
    if (progress >= 1) return stageCount - 1
    return Math.min(stageCount - 1, Math.floor(progress * stageCount))
  }

  function applyMessage (progress) {
    if (!messageEl || !stageCount) return
    var idx = stageFor(progress)
    if (idx === stageIndex) return
    stageIndex = idx
    var text = messages[idx]
    if (!text) return
    messageEl.classList.remove('is-swap')
    messageEl.textContent = text
  }

  function applyPercent (progress) {
    if (!percentEl || config.showPercent === false) return
    var p = Math.min(100, Math.max(0, Math.floor(progress * 100 + 1e-6)))
    if (progress >= 1) p = 100
    if (p === displayPercent) return
    // 收尾阶段：直接跳到目标，避免 1% 步进拖很久
    if (snapFinish || finishing) {
      displayPercent = p
      percentEl.textContent = p + '%'
      return
    }
    if (displayPercent < 0) {
      displayPercent = p
      percentEl.textContent = p + '%'
      return
    }
    if (p > displayPercent) {
      // 每帧最多 +3，仍可读，但不至于装匀速假爬
      displayPercent = Math.min(p, displayPercent + 3)
      percentEl.textContent = displayPercent + '%'
    }
  }

  function readBarProgress () {
    if (!barProgress) return 0
    var t = barProgress.style.transform || ''
    var m = /translateX\(\s*(-?[\d.]+)\s*%\s*\)/.exec(t)
    if (!m) return 0
    return clamp01((100 + parseFloat(m[1], 10)) / 100)
  }

  function applyVisual (progress) {
    progress = clamp01(progress)
    if (!finishing && progress < display) progress = display
    display = progress
    if (barProgress) barProgress.style.transform = 'translateX(' + (-100 + progress * 100) + '%)'
    if (ring) ring.style.strokeDashoffset = circumference * (1 - progress)
    if (meterFill) meterFill.style.width = (Math.round(progress * 1000) / 10) + '%'
    applyPercent(progress)
    applyMessage(progress)
  }

  function setReal (next) {
    if (done || finishing) return
    next = clamp01(next)
    // 完成前真实进度封顶 0.92，留给 finish 冲刺
    next = Math.min(next, 0.92)
    if (next <= real) return
    real = next
    kick()
  }

  function showBar () {
    if (done || !bar || early.show || root.classList.contains('rt-show-loader')) return
    bar.classList.add('is-active')
    root.classList.add('rt-topbar-loading')
    barShown = true
  }

  function hideBar () {
    if (bar) bar.classList.remove('is-active')
    root.classList.remove('rt-topbar-loading')
    barShown = false
    if (barProgress) {
      barProgress.style.transition = 'none'
      barProgress.style.transform = 'translateX(-100%)'
      void barProgress.offsetWidth
      barProgress.style.transition = ''
    }
    display = 0
    real = 0
  }

  /**
   * 未完成时的「防卡死」爬升（不是字节进度）：
   * - 全屏：最多爬到 0.82，指数减速（保证数字会动，不会卡 0）
   * - 软导航：最多爬到 0.80
   */
  function stallFloor () {
    if (finishing) return 1
    var elapsed = Math.max(0, performance.now() - start)
    if (softNav) {
      var soft = 0.12 + 0.68 * (1 - Math.exp(-elapsed / 900))
      return Math.min(0.8, soft)
    }
    if (early.show) {
      // 全屏：前 300ms 就会过 10%+，缓慢逼近 82%
      var full = 0.04 + 0.78 * (1 - Math.exp(-elapsed / 1100))
      return Math.min(0.82, full)
    }
    var top = 0.08 + 0.5 * (1 - Math.exp(-elapsed / 1600))
    return Math.min(0.55, top)
  }

  function completeAndHide () {
    display = 1
    displayPercent = 100
    if (percentEl && config.showPercent !== false) percentEl.textContent = '100%'
    if (meterFill) meterFill.style.width = '100%'
    applyMessage(1)
    if (ring) ring.style.strokeDashoffset = 0
    if (barProgress) {
      barProgress.style.transition = 'transform .1s linear'
      barProgress.style.transform = 'translateX(0%)'
    }
    done = true
    finishing = false
    snapFinish = false
    softNav = false
    try { sessionStorage.setItem('rt_loaded', '1') } catch (e) {}
    root.setAttribute('data-rt-loaded', 'true')
    // 顶栏：到 100% 后极短停留再收；全屏：离场 + 从偏移位滑到正确顶位
    var hideDelay = early.show ? 140 : 120
    setTimeout(function () {
      if (loader) {
        loader.classList.add('is-done')
        loader.setAttribute('aria-hidden', 'true')
      }
      root.classList.remove('rt-show-loader', 'rt-page-settled')
      root.classList.add('rt-skip-loader')
      if (early.show) {
        playPageEnter()
      }
      hideBar()
    }, hideDelay)
  }

  function settlePageEnter () {
    if (root.classList.contains('rt-page-settled')) return
    root.classList.remove('rt-page-enter')
    root.classList.add('rt-page-settled')
    // 必须清掉 transform（含 identity），否则 full_page 的 background-attachment:fixed 会偏移
    ;['#body-wrap', '#web_bg', '#sidebar', '#content-inner', '#footer', '#page-header'].forEach(function (sel) {
      var el = document.querySelector(sel)
      if (!el) return
      el.style.animation = 'none'
      el.style.removeProperty('transform')
      el.style.opacity = '1'
      // 强制 reflow 后再允许恢复 fixed
      void el.offsetWidth
      el.style.removeProperty('animation')
    })
  }

  function playPageEnter () {
    var initialScrollY = window.scrollY || document.documentElement.scrollTop || 0
    root.classList.remove('rt-page-enter', 'rt-page-settled')
    // loading 期间页面未锁滚动，用户可能已滚到下方。
    // 入场动画起点带 translateY(-36px)，只有非历史返回且停留在顶部时才需要校正，
    // 否则这行 scrollTo(0,0) 会把已滚动或后退恢复的用户硬拉回顶部（首页回弹 bug）。
    if (early.type !== 'back_forward' && initialScrollY < 5) {
      window.scrollTo(0, 0)
    }
    void root.offsetWidth
    root.classList.add('rt-page-enter')

    var body = document.getElementById('body-wrap')
    var settled = false
    // 记录入场动画期间用户是否主动滚动（含拖滚动条，用 scroll 事件兜底）
    var userScrolled = false
    function markUserScroll () { userScrolled = true }
    window.addEventListener('wheel', markUserScroll, { passive: true })
    window.addEventListener('touchmove', markUserScroll, { passive: true })
    window.addEventListener('keydown', markUserScroll, { passive: true })
    window.addEventListener('scroll', markUserScroll, { passive: true })

    function doneEnter () {
      if (settled) return
      settled = true
      if (body) body.removeEventListener('animationend', onAnimEnd)
      window.removeEventListener('wheel', markUserScroll)
      window.removeEventListener('touchmove', markUserScroll)
      window.removeEventListener('keydown', markUserScroll)
      window.removeEventListener('scroll', markUserScroll)
      settlePageEnter()
      // 仅非后退导航且初始与当前均处于顶部偏移范围内时校正一次，防止动画期间被惯性推动；
      // 若已在动画期间滚动或为历史恢复位置则保留原位。
      var currentScrollY = window.scrollY || document.documentElement.scrollTop || 0
      if (!userScrolled && early.type !== 'back_forward' && initialScrollY < 5 && currentScrollY <= 45) {
        window.scrollTo(0, 0)
      }
    }
    function onAnimEnd (e) {
      if (e.target !== body) return
      if (e.animationName && String(e.animationName).indexOf('rt-page-slide-in') === -1) return
      doneEnter()
    }
    if (body) body.addEventListener('animationend', onAnimEnd)
    // 兜底：略长于 1.25s
    setTimeout(doneEnter, 1400)
  }

  function frame (ts) {
    raf = 0
    if (done) return
    if (!lastTs) lastTs = ts
    var dt = Math.min(48, Math.max(0, ts - lastTs))
    lastTs = ts

    var goal
    if (finishing) {
      goal = 1
    } else {
      goal = Math.max(real, stallFloor(), display)
    }

    var gap = goal - display
    if (gap > 0) {
      var speed
      if (finishing || snapFinish) {
        // 完成：约 120–180ms 冲到 100%，不再慢悠悠
        speed = Math.max(4.5, gap * 12)
      } else if (softNav) {
        // 软导航等待：跟 real/stall，速度随 gap，但不假装匀速灌满
        speed = Math.max(0.15, Math.min(1.2, gap * 2.5))
      } else if (early.show) {
        // 全屏：阶段文案需要一点停留，但仍跟 real
        var perStage = 1 / stageCount
        var maxPerSec = Math.max(0.45, perStage * 2.8)
        speed = Math.min(maxPerSec, Math.max(gap * 3.5, 0.28))
      } else {
        // 首屏顶栏
        speed = Math.max(0.35, Math.min(2.2, gap * 3))
      }
      display = Math.min(goal, display + speed * (dt / 1000))
    }

    applyVisual(display)

    var percentCatching = !snapFinish &&
      percentEl &&
      config.showPercent !== false &&
      !finishing &&
      displayPercent >= 0 &&
      displayPercent < Math.floor(display * 100 + 1e-6)

    if (finishing && display >= 0.995 && !percentCatching) {
      // 全屏最短展示时间，避免还没涨起来就消失 / 数字停在 0
      if (early.show && minDuration > 0 && performance.now() - start < minDuration) {
        kick()
        return
      }
      completeAndHide()
      return
    }

    // 关键：未完成时必须持续 rAF。stallFloor 随时间涨，gap 暂时为 0 时若停表会永远卡死
    if (!done && (finishing || early.show || softNav || barShown || percentCatching || gap > 0.0005)) {
      kick()
    }
  }

  function kick () {
    if (!done && !raf) raf = requestAnimationFrame(frame)
  }

  function watchImages () {
    var images = Array.prototype.slice.call(document.images || []).filter(function (img) {
      return img.loading !== 'lazy'
    })
    imageTotal = images.length
    if (!imageTotal) {
      setReal(0.68)
      return
    }
    function settled () {
      imageDone++
      // 图片完成：0.45 → 0.88 区间，真实比例
      setReal(0.45 + (imageDone / imageTotal) * 0.43)
    }
    images.forEach(function (image) {
      if (image.complete) settled()
      else {
        image.addEventListener('load', settled, { once: true })
        image.addEventListener('error', settled, { once: true })
      }
    })
  }

  function finish (opts) {
    opts = opts || {}
    if (done) {
      hideBar()
      return
    }
    if (finishing && !opts.force) return
    finishing = true
    finishAt = performance.now()
    snapFinish = opts.snap !== false // 默认快速收尾
    real = 1
    if (observer) {
      try { observer.disconnect() } catch (e) {}
      observer = null
    }
    if (hardTimeout) {
      clearTimeout(hardTimeout)
      hardTimeout = 0
    }
    if (softHardTimeout) {
      clearTimeout(softHardTimeout)
      softHardTimeout = 0
    }
    // 全屏且还没展示够：先把 real 拉满，继续帧动画涨数字，再 complete
    if (early.show && performance.now() - start < minDuration) {
      // 至少抬到当前 stall 之上，保证 visibly 在动
      if (display < 0.15) {
        display = Math.max(display, 0.12)
        applyVisual(display)
      }
      kick()
      return
    }
    // 顶栏：已经很高或要求立即完成
    if (!early.show && (display >= 0.9 || opts.immediate)) {
      applyVisual(1)
      completeAndHide()
      return
    }
    kick()
  }

  // —— 首屏启动 ——
  if (early.show) {
    setReal(0.08)
    display = Math.max(display, 0.05)
  }
  applyVisual(display)
  kick()

  if (!early.show) {
    var barDelay = Math.max(0, Number(config.barDelay) || 0)
    if (barDelay > 0 && !barShown) setTimeout(showBar, barDelay)
    else showBar()
  }

  if ('PerformanceObserver' in window) {
    try {
      var resourceCount = performance.getEntriesByType('resource').length
      if (resourceCount > 0) {
        setReal(Math.min(0.4, 0.1 + Math.log(resourceCount + 1) / Math.log(40) * 0.3))
      }
      observer = new PerformanceObserver(function (list) {
        resourceCount += list.getEntries().length
        // 资源事件最高推到 ~0.7，其余靠 DOM/图片/load
        setReal(Math.min(0.7, 0.12 + Math.log(resourceCount + 1) / Math.log(40) * 0.5))
      })
      observer.observe({ type: 'resource', buffered: true })
    } catch (e) {}
  }

  function onDomReady () {
    setReal(0.5)
    watchImages()
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onDomReady, { once: true })
  } else {
    onDomReady()
  }

  if (document.readyState === 'complete') finish({ snap: true })
  else window.addEventListener('load', function () { finish({ snap: true }) }, { once: true })

  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return
    try { sessionStorage.removeItem('rt_nav_bar') } catch (e) {}
    if (done || !early.show) {
      root.classList.remove('rt-show-loader', 'rt-page-enter')
      root.classList.add('rt-skip-loader')
    }
    finish({ snap: true, immediate: true })
    hideBar()
  })
  hardTimeout = setTimeout(function () { finish({ snap: true }) }, maxDuration)

  function armLeaveTopbar () {
    if (window.pjax && document.documentElement.getAttribute('data-rt-pjax') === '1') return
    if (config.navigation === true && loader) {
      hideBar()
      loader.classList.remove('is-done')
      loader.setAttribute('aria-hidden', 'false')
      root.classList.remove('rt-skip-loader')
      root.classList.add('rt-show-loader')
      return
    }
    root.classList.add('rt-topbar-loading')
    if (bar) bar.classList.add('is-active')
    var leaveP = Math.max(readBarProgress(), display, 0.1)
    leaveP = Math.min(0.85, leaveP + 0.05)
    display = leaveP
    real = Math.max(real, leaveP)
    if (barProgress) barProgress.style.transform = 'translateX(' + (-100 + leaveP * 100) + '%)'
    try { sessionStorage.setItem('rt_nav_bar', '1') } catch (e) {}
  }
  window.addEventListener('beforeunload', armLeaveTopbar)
  window.addEventListener('pagehide', armLeaveTopbar)

  // —— PJAX 软导航 ——
  function beginSoftNav () {
    if (config.enable === false) return
    softNav = true
    if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
    if (softHardTimeout) {
      clearTimeout(softHardTimeout)
      softHardTimeout = 0
    }
    done = false
    finishing = false
    snapFinish = false
    lastTs = 0
    start = performance.now()

    var current = Math.max(readBarProgress(), display, 0)
    // 新导航：若已收起则从 0.12 起；若还在显示则从当前继续（不回退）
    var startAt = current > 0.02 ? current : 0.12
    display = startAt
    // 真实进度：请求已发出 ≈ 15%–25%，其余等 complete
    real = Math.max(0.2, startAt)
    displayPercent = -1
    stageIndex = -1
    showBar()
    applyVisual(display)
    kick()
    // 慢请求兜底：别卡死在低位，仍低于等待态上限 80%（完整要等 complete）
    softHardTimeout = setTimeout(function () {
      if (softNav && !finishing && !done) setReal(0.75)
    }, 400)
  }

  function endSoftNav () {
    if (softHardTimeout) {
      clearTimeout(softHardTimeout)
      softHardTimeout = 0
    }
    if (!softNav && done) {
      hideBar()
      return
    }
    // 页面片段已替换完成 → 真实完成，快速冲 100% 并收起
    softNav = false
    finish({ snap: true, immediate: display >= 0.5 })
  }

  window.__RT_TOPBAR__ = {
    start: beginSoftNav,
    end: endSoftNav,
    show: showBar,
    hide: hideBar
  }

  document.addEventListener('pjax:send', beginSoftNav)
  document.addEventListener('pjax:complete', endSoftNav)
  document.addEventListener('pjax:error', endSoftNav)

  var originalTitle = document.title
  var titleHijacked = false
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (!titleHijacked) originalTitle = document.title
      document.title = '【回来看看】Reiki'
      titleHijacked = true
    } else if (titleHijacked) {
      document.title = originalTitle
      titleHijacked = false
    }
  })
})()

/* 阅读滚动进度：全宽淡轨 + 主色填充（与 #loading-bar 严格互斥，兼容 PJAX 重置） */
;(function () {
  'use strict'

  if (window.__rtProgressBarInit) return
  window.__rtProgressBarInit = true

  var rootEl = document.documentElement
  var barEl = null
  var fillEl = null
  var rafId = 0

  function ensureBar () {
    if (!barEl || !document.body.contains(barEl)) {
      barEl = document.getElementById('rt-progress-bar')
      if (!barEl) {
        barEl = document.createElement('div')
        barEl.id = 'rt-progress-bar'
        barEl.setAttribute('aria-hidden', 'true')
        fillEl = document.createElement('div')
        fillEl.className = 'rt-progress-fill'
        barEl.appendChild(fillEl)
        document.body.appendChild(barEl)
      } else {
        fillEl = barEl.querySelector('.rt-progress-fill')
      }
    }
    return barEl
  }

  function isLoadingActive () {
    return rootEl.classList.contains('rt-show-loader') ||
      rootEl.classList.contains('rt-topbar-loading')
  }

  function reset () {
    ensureBar()
    if (fillEl) fillEl.style.width = '0%'
    if (barEl) {
      barEl.classList.remove('is-visible', 'is-done')
    }
  }

  function update () {
    rafId = 0
    ensureBar()
    if (!barEl || !fillEl) return
    if (isLoadingActive()) {
      barEl.classList.remove('is-visible', 'is-done')
      return
    }
    var scrollTop = window.pageYOffset || rootEl.scrollTop || 0
    var scrollHeight = rootEl.scrollHeight - window.innerHeight
    var percent = scrollHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / scrollHeight) * 100)) : 0
    fillEl.style.width = percent + '%'
    barEl.classList.toggle('is-visible', percent > 0.2)
    barEl.classList.toggle('is-done', percent >= 99.5)
  }

  function scheduleUpdate () {
    if (!rafId) rafId = requestAnimationFrame(update)
  }

  function init () {
    ensureBar()
    scheduleUpdate()
  }

  window.addEventListener('scroll', scheduleUpdate, { passive: true })
  window.addEventListener('resize', scheduleUpdate, { passive: true })

  document.addEventListener('pjax:send', function () {
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
    reset()
  })
  document.addEventListener('pjax:complete', init)
  document.addEventListener('pjax:success', init)
  document.addEventListener('pjax:error', init)

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true })
  } else {
    init()
  }
})()

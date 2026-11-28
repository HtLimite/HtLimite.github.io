/* 一次性入场动效：无滚动监听、无持续动画循环，兼容 PJAX。 */
;(function () {
  'use strict'

  var observer = null
  var fallbackTimer = null

  function destroy () {
    if (observer) observer.disconnect()
    if (fallbackTimer) window.clearTimeout(fallbackTimer)
    observer = null
    fallbackTimer = null
  }

  function revealAll (nodes) {
    nodes.forEach(function (node) {
      node.classList.add('is-revealed')
    })
  }

  function init (root) {
    destroy()

    var scope = root || document
    var nodes = Array.prototype.slice.call(scope.querySelectorAll('[data-motion]'))
    if (!nodes.length) return

    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || !window.IntersectionObserver) {
      revealAll(nodes)
      return
    }

    var nextObserver = new window.IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return
        entry.target.classList.add('is-revealed')
        nextObserver.unobserve(entry.target)
      })
    }, {
      rootMargin: '0px 0px -8% 0px',
      threshold: 0.08
    })

    observer = nextObserver
    nodes.forEach(function (node) {
      if (!node.classList.contains('is-revealed')) {
        node.classList.add('is-motion-pending')
        nextObserver.observe(node)
      }
    })

    // 后台标签页可能节流观察器；一次性兜底避免内容永久透明。
    fallbackTimer = window.setTimeout(function () {
      revealAll(nodes)
      destroy()
    }, 1600)
  }

  window.RTMotion = {
    init: init,
    destroy: destroy
  }

  document.addEventListener('pjax:send', destroy)
  document.addEventListener('pjax:complete', function () { init(document) })

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { init(document) })
  } else {
    init(document)
  }
})()

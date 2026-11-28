/* 阅读滚动进度：全宽淡轨 + 主色填充（与加载条视觉分离） */
;(function () {
  'use strict'

  function initProgressBar () {
    if (document.getElementById('rt-progress-bar')) return

    var root = document.createElement('div')
    root.id = 'rt-progress-bar'
    root.setAttribute('aria-hidden', 'true')

    var fill = document.createElement('div')
    fill.className = 'rt-progress-fill'
    root.appendChild(fill)
    document.body.appendChild(root)

    function update () {
      var scrollTop = window.pageYOffset || document.documentElement.scrollTop
      var scrollHeight = document.documentElement.scrollHeight - window.innerHeight
      var percent = scrollHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / scrollHeight) * 100)) : 0
      fill.style.width = percent + '%'
      root.classList.toggle('is-visible', percent > 0.2)
      root.classList.toggle('is-done', percent >= 99.5)
    }

    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    update()
  }

  document.addEventListener('pjax:complete', initProgressBar)
  document.addEventListener('pjax:success', initProgressBar)

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initProgressBar)
  } else {
    initProgressBar()
  }
})()

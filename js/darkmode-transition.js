/* 暗黑模式切换轻量过渡动画（仅切换瞬间生效，避免常驻全站重绘） */
(function () {
  'use strict';

  var switchTimer = null;

  function injectTransitionStyle() {
    if (document.getElementById('rt-darkmode-transition')) return;
    var style = document.createElement('style');
    style.id = 'rt-darkmode-transition';
    style.textContent = [
      'html.rt-theme-switching body,',
      'html.rt-theme-switching #web_bg,',
      'html.rt-theme-switching #nav,',
      'html.rt-theme-switching #aside-content .card-widget,',
      'html.rt-theme-switching .recent-post-item,',
      'html.rt-theme-switching #post,',
      'html.rt-theme-switching #page,',
      'html.rt-theme-switching #archive,',
      'html.rt-theme-switching #tag,',
      'html.rt-theme-switching #category,',
      'html.rt-theme-switching #footer,',
      'html.rt-theme-switching #rightside > div > button,',
      'html.rt-theme-switching #rightside > div > a,',
      'html.rt-theme-switching #search-dialog,',
      'html.rt-theme-switching #article-container pre,',
      'html.rt-theme-switching #article-container code {',
      '  transition: background-color 0.28s ease, color 0.28s ease, border-color 0.28s ease, box-shadow 0.28s ease !important;',
      '}',
      '@media (prefers-reduced-motion: reduce) {',
      '  html.rt-theme-switching * {',
      '    transition: none !important;',
      '  }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  window.__rtThemeTransition = function (applyFn) {
    if (typeof applyFn !== 'function') return;
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      applyFn();
      return;
    }

    injectTransitionStyle();
    var root = document.documentElement;
    root.classList.add('rt-theme-switching');
    clearTimeout(switchTimer);

    try {
      applyFn();
    } finally {
      switchTimer = setTimeout(function () {
        root.classList.remove('rt-theme-switching');
      }, 320);
    }
  };

  document.addEventListener('pjax:complete', injectTransitionStyle);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectTransitionStyle);
  } else {
    injectTransitionStyle();
  }
})();

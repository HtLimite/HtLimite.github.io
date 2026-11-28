/* 暗黑模式切换过渡动画 */
(function () {
  'use strict';

  function injectTransition() {
    if (document.getElementById('rt-darkmode-transition')) return;
    var style = document.createElement('style');
    style.id = 'rt-darkmode-transition';
    style.textContent = [
      '/* 暗黑模式切换平滑过渡 */',
      '#web_bg,',
      '#content-inner,',
      '#header,',
      '.page,',
      '.post-content,',
      '#archive,',
      '.category-lists,',
      '#tag,',
      '#category,',
      '.article-container,',
      '#aside-content,',
      '.card-content,',
      '.author-content,',
      '.layout,',
      'body {',
      '  transition: background-color 0.4s ease, color 0.4s ease, border-color 0.4s ease !important;',
      '}',
      'a, h1, h2, h3, h4, h5, h6, span, div, p, li, td, th {',
      '  transition: color 0.4s ease;',
      '}',
      '#nav,',
      '.menus_item,',
      '#toggle-menu,',
      '#search-button {',
      '  transition: background-color 0.4s ease, color 0.4s ease;',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  // PJAX 兼容
  document.addEventListener('pjax:complete', injectTransition);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectTransition);
  } else {
    injectTransition();
  }
})();

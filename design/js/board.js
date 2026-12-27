/* ==========================================================================
   拾音 SHIYIN · 设计稿交互脚本（原生 JS，无依赖）
   1. 生成伪随机波形条   2. 展板分区切换   3. 桌面端画板等比缩放
   4. 少量状态微交互（播放/喜欢/开关/胶囊）
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- 1. 波形条 ---------- */
  function buildWaves() {
    document.querySelectorAll('[data-wave]').forEach(function (el) {
      var n = parseInt(el.dataset.wave, 10) || 48;
      var p = Math.max(0, Math.min(1, parseFloat(el.dataset.progress || '0.4')));
      var seed = parseFloat(el.dataset.seed) || 1;
      var curIndex = Math.min(n - 1, Math.floor(p * n));
      el.textContent = '';
      for (var i = 0; i < n; i++) {
        var t = i / (n - 1);
        var env = 0.62 + 0.38 * Math.sin(t * Math.PI);
        var r1 = Math.abs(Math.sin((i + 1) * 12.9898 * seed + seed * 1.7) * 43758.5453) % 1;
        var r2 = Math.abs(Math.sin((i + 1) * 4.1414 + seed * 3.3) * 15731.743) % 1;
        var h = Math.round(16 + env * (18 + r1 * 46 + r2 * 22));
        var bar = document.createElement('i');
        bar.style.height = Math.min(96, h) + '%';
        if (i < curIndex) bar.className = 'on';
        else if (i === curIndex) bar.className = 'cur';
        el.appendChild(bar);
      }
    });
  }

  /* ---------- 2. 分区切换 ---------- */
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.board-tab'));
  var panels = Array.prototype.slice.call(document.querySelectorAll('.panel'));

  function activate(name, updateHash) {
    tabs.forEach(function (t) {
      var on = t.dataset.tab === name;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    panels.forEach(function (p) {
      p.classList.toggle('is-active', p.dataset.panel === name);
    });
    if (updateHash) {
      try { history.replaceState(null, '', '#' + name); } catch (err) { /* file:// 下忽略 */ }
    }
    window.requestAnimationFrame(fitDesktops);
  }

  tabs.forEach(function (t) {
    t.addEventListener('click', function () { activate(t.dataset.tab, true); });
  });

  /* ---------- 3. 桌面端画板等比缩放 ---------- */
  var FRAME_W = 1460;
  var FRAME_H = 920;

  function fitDesktops() {
    document.querySelectorAll('.desktop-frame').forEach(function (frame) {
      var parent = frame.parentElement;
      if (!parent) return;
      var avail = parent.clientWidth;
      if (!avail) return; // 面板隐藏时跳过
      var s = Math.min(1, avail / FRAME_W);
      var offset = Math.max(0, (avail - FRAME_W * s) / 2);
      frame.style.transform = 'scale(' + s + ')';
      frame.style.marginLeft = offset + 'px';
      frame.style.marginBottom = -(FRAME_H * (1 - s)) + 'px';
      var cap = parent.querySelector('figcaption');
      if (cap) cap.style.marginLeft = offset + 'px';
    });
  }

  /* ---------- 4. 微交互 ---------- */
  function iconUse(btn) {
    return btn.querySelector(':scope > .ic use') || btn.querySelector(':scope > use');
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('button, .switch') : null;
    if (!btn) return;

    // 开关
    if (btn.classList.contains('switch')) {
      var on = btn.classList.toggle('is-on');
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      return;
    }

    // 胶囊（分组单选）
    if (btn.classList.contains('chip')) {
      var group = btn.parentElement;
      if (group && (group.classList.contains('chips-scroll') || group.classList.contains('lib-chips'))) {
        Array.prototype.forEach.call(group.querySelectorAll('.chip'), function (c) {
          c.classList.toggle('is-active', c === btn);
        });
      }
      return;
    }

    var label = btn.getAttribute('aria-label') || '';
    var use = iconUse(btn);
    if (!use) return;
    var href = use.getAttribute('href');

    // 播放 / 暂停
    if (label === '暂停' || label === '播放') {
      var toPlay = href === '#i-pause';
      use.setAttribute('href', toPlay ? '#i-play' : '#i-pause');
      btn.setAttribute('aria-label', toPlay ? '播放' : '暂停');
      return;
    }

    // 喜欢 / 收藏
    if (/喜欢|收藏/.test(label) && (href === '#i-heart' || href === '#i-heart-fill')) {
      var liked = href === '#i-heart-fill';
      use.setAttribute('href', liked ? '#i-heart' : '#i-heart-fill');
      btn.classList.toggle('is-liked', !liked);
      btn.setAttribute('aria-label', label.charAt(0) === '已' ? label.slice(1) : '已' + label);
    }
  });

  /* ---------- 5. 主题切换（深色 · 夜幕 / 浅色 · 晨雾） ---------- */
  var themeBtns = Array.prototype.slice.call(document.querySelectorAll('.theme-btn'));
  var themeLabel = document.getElementById('themeLabel');
  var themeMeta = document.getElementById('themeColor');

  function setTheme(name, persist) {
    var light = name === 'light';
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    themeBtns.forEach(function (b) {
      var on = b.dataset.themeSet === name;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (themeLabel) themeLabel.textContent = light ? '浅色主题 · 晨雾' : '深色主题 · 夜幕';
    if (themeMeta) themeMeta.setAttribute('content', light ? '#F2F5F3' : '#09090B');
    if (persist) {
      try { localStorage.setItem('shiyin-theme', light ? 'light' : 'dark'); } catch (err) { /* 忽略 */ }
    }
  }

  themeBtns.forEach(function (b) {
    b.addEventListener('click', function () { setTheme(b.dataset.themeSet, true); });
  });

  /* ---------- 启动 ---------- */
  buildWaves();

  var initial = (window.location.hash || '').replace('#', '');
  var queryTheme = '';
  try { queryTheme = new URLSearchParams(window.location.search).get('theme') || ''; } catch (err) { /* 忽略 */ }
  var savedTheme = '';
  try { savedTheme = localStorage.getItem('shiyin-theme') || ''; } catch (err) { /* 忽略 */ }

  var startTheme = queryTheme === 'light' || queryTheme === 'dark' ? queryTheme : (savedTheme === 'light' ? 'light' : 'dark');
  if (initial === 'light') { startTheme = 'light'; initial = 'mobile'; }
  setTheme(startTheme, false);

  if (initial === 'desktop' || initial === 'spec') activate(initial, false);
  else fitDesktops();

  window.addEventListener('resize', fitDesktops);
  window.addEventListener('load', fitDesktops);
})();

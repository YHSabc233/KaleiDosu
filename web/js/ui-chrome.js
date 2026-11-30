/* 界面外壳：底部条重排、移动端抽屉、齿轮按钮 */
(function () {
  const GEAR = '<svg viewBox="0 0 24 24" style="width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z"/></svg>';
  const X = '<svg viewBox="0 0 24 24" style="width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round"><path d="M6.5 6.5l11 11"/><path d="M17.5 6.5l-11 11"/></svg>';

  function restructure() {
    const cp = document.getElementById('control-panel');
    if (cp && !cp.dataset.rebuilt) {
      const gs = [...cp.querySelectorAll(':scope > .control-group')];
      const status = cp.querySelector('#status-text');
      if (gs.length >= 2) {
        const left = gs[0], right = gs[1];
        const prog = gs.find(g => g.classList.contains('group-progress')) || gs[2];

        const progRow = document.createElement('div');
        progRow.className = 'cp-prog';
        if (prog) progRow.append(prog);

        const row = document.createElement('div');
        row.className = 'cp-row';
        const lw = document.createElement('div'); lw.className = 'cp-left'; lw.append(left);
        const rw = document.createElement('div'); rw.className = 'cp-right';
        if (right) rw.append(right);
        row.append(lw, rw);

        cp.append(progRow, row);
        if (status) cp.append(status);
      }
      cp.dataset.rebuilt = '1';
    }

    // 动作条从 config-card 里独立出来，避免和设置格混排
    const actions = document.querySelector('.config-actions');
    const card = document.querySelector('.config-card');
    if (actions && card && actions.parentElement === card && !card.dataset.split) {
      card.append(actions);   // 保持在末尾，但让 CSS 单独成行
      card.dataset.split = '1';
    }
  }

  function buildChrome() {
    const side = document.querySelector('.side-panel');
    if (!side) return;

    if (!document.getElementById('uiScrim')) {
      const scrim = document.createElement('div');
      scrim.id = 'uiScrim';
      scrim.addEventListener('click', () => document.body.classList.remove('ui-drawer'));
      document.body.append(scrim);
    }

    if (!document.getElementById('uiGear')) {
      const gear = document.createElement('button');
      gear.id = 'uiGear'; gear.className = 'ui-gear';
      gear.innerHTML = GEAR; gear.title = '设置'; gear.setAttribute('aria-label', '设置');
      gear.addEventListener('click', () => document.body.classList.toggle('ui-drawer'));
      const host = document.querySelector('#control-panel .cp-right > .control-group') || document.body;
      host.append(gear);
    }

    if (!side.querySelector('.ui-close')) {
      const close = document.createElement('button');
      close.className = 'ui-close'; close.innerHTML = X; close.title = '关闭设置';
      close.addEventListener('click', () => document.body.classList.remove('ui-drawer'));
      side.prepend(close);
    }
  }

  function boot() { restructure(); buildChrome(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  setTimeout(boot, 600);   // 兜底：等页面脚本把内容填进来后再校一次

  // 拖放 .osz 直接导入（把文件塞回 input 再触发 change，复用现有流程）
  const wrap = document.getElementById('canvas-wrapper');
  ['dragover', 'dragenter'].forEach(ev => addEventListener(ev, e => {
    e.preventDefault();
    if (wrap) wrap.classList.add('dragging');
  }));
  addEventListener('dragleave', e => {
    if (!e.relatedTarget && wrap) wrap.classList.remove('dragging');
  });
  addEventListener('drop', e => {
    e.preventDefault();
    if (wrap) wrap.classList.remove('dragging');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    const input = document.getElementById('osz');
    if (!f || !input) return;
    try {
      const dt = new DataTransfer();
      dt.items.add(f);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (err) {}
  });

  // 弹层打开时收起抽屉，避免两层遮罩叠着
  document.addEventListener('click', (e) => {
    if (e.target.closest('#aboutBtn,#changelogBtn,#storageBtn,#shareBtn,#dlOpenBtn')) {
      document.body.classList.remove('ui-drawer');
    }
  }, true);
  // Esc 只关抽屉；有弹层开着时不抢
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const popOpen = ['#ab-panel', '#changelog-panel', '#dl-panel', '#storage-panel', '#sharelinks-panel', '#qr-panel']
      .some(sel => { const el = document.querySelector(sel); return el && (el.classList.contains('on') || getComputedStyle(el).display !== 'none'); });
    if (!popOpen) document.body.classList.remove('ui-drawer');
  });
})();

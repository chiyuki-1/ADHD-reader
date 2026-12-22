const MODULE_NAME = 'adhd_reader_yuki';
const DEFAULT_ICON_URL = 'https://pub-48dc71658f41402c99bcd8033a8a0b60.r2.dev/a51809f2clccf6be3ed8afdbc8009f8a.png';
const EDGE_MARGIN = 8;
const FAB_SIZE = 48;

const DEFAULT_SETTINGS = Object.freeze({
  iconUrl: DEFAULT_ICON_URL,
  fabSide: 'right',
  fabYRatio: 0.65,
});

function getSettings() {
  const { extensionSettings } = SillyTavern.getContext();
  if (!extensionSettings[MODULE_NAME]) {
    extensionSettings[MODULE_NAME] = { ...DEFAULT_SETTINGS };
  }
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!Object.hasOwn(extensionSettings[MODULE_NAME], key)) {
      extensionSettings[MODULE_NAME][key] = DEFAULT_SETTINGS[key];
    }
  }
  return extensionSettings[MODULE_NAME];
}

function saveSettings() {
  const { saveSettingsDebounced } = SillyTavern.getContext();
  saveSettingsDebounced();
}

function isValidIconUrl(url) {
  return /^https?:\/\//i.test(url) || /^data:image\//i.test(url);
}

function applyImage(imgEl, fallbackEl, url) {
  const cleanUrl = (url || '').trim();
  if (!isValidIconUrl(cleanUrl)) {
    imgEl.style.display = 'none';
    imgEl.removeAttribute('src');
    if (fallbackEl) fallbackEl.style.display = 'flex';
    return;
  }

  if (imgEl.getAttribute('src') === cleanUrl && imgEl.complete && imgEl.naturalWidth > 0) {
    imgEl.style.display = 'block';
    if (fallbackEl) fallbackEl.style.display = 'none';
    return;
  }

  imgEl.onload = () => {
    imgEl.style.display = 'block';
    if (fallbackEl) fallbackEl.style.display = 'none';
  };
  imgEl.onerror = () => {
    imgEl.style.display = 'none';
    if (fallbackEl) fallbackEl.style.display = 'flex';
  };
  imgEl.src = cleanUrl;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function positionFab(fab, settings) {
  const maxTop = Math.max(EDGE_MARGIN, window.innerHeight - FAB_SIZE - EDGE_MARGIN);
  const maxLeft = Math.max(EDGE_MARGIN, window.innerWidth - FAB_SIZE - EDGE_MARGIN);
  const top = clamp(window.innerHeight * settings.fabYRatio - FAB_SIZE / 2, EDGE_MARGIN, maxTop);
  const left = settings.fabSide === 'left' ? EDGE_MARGIN : maxLeft;

  fab.style.top = `${top}px`;
  fab.style.left = `${left}px`;
}

function initExtension() {
  if (document.getElementById('adhd-yuki-fab')) return;

  const settings = getSettings();

  // 1. 创建悬浮球
  const fab = document.createElement('button');
  fab.id = 'adhd-yuki-fab';
  fab.type = 'button';
  fab.title = 'ADHD-reader by yuki';
  fab.setAttribute('aria-label', '打开 ADHD-reader 设置');
  fab.draggable = false;

  const fabImg = document.createElement('img');
  fabImg.alt = 'ADHD-reader';
  fabImg.draggable = false;

  const fabFallback = document.createElement('span');
  fabFallback.id = 'adhd-yuki-fab-fallback';
  fabFallback.textContent = 'A';

  fab.append(fabImg, fabFallback);

  // 2. 创建遮罩和底部设置面板
  const backdrop = document.createElement('div');
  backdrop.id = 'adhd-yuki-backdrop';

  const panel = document.createElement('div');
  panel.id = 'adhd-yuki-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'ADHD-reader by yuki 设置');
  panel.innerHTML = `
        <div class="adhd-yuki-header">
            <span class="adhd-yuki-title">ADHD-reader by yuki</span>
            <button type="button" class="adhd-yuki-close" aria-label="关闭">×</button>
        </div>

        <div class="adhd-yuki-section">
            <label class="adhd-yuki-label" for="adhd-yuki-icon-input">悬浮球图标链接</label>
            <div class="adhd-yuki-icon-row">
                <div class="adhd-yuki-preview">
                    <img id="adhd-yuki-preview-img" alt="图标预览" />
                    <span id="adhd-yuki-preview-fallback" style="display:none;font-weight:700;">A</span>
                </div>
                <input
                    id="adhd-yuki-icon-input"
                    class="adhd-yuki-input"
                    type="url"
                    placeholder="粘贴 https://... 图片链接"
                    autocomplete="off"
                />
            </div>
            <div class="adhd-yuki-btn-row">
                <button type="button" id="adhd-yuki-save-icon" class="adhd-yuki-btn is-primary">保存图标</button>
                <button type="button" id="adhd-yuki-reset-icon" class="adhd-yuki-btn">恢复默认</button>
            </div>
            <div id="adhd-yuki-status" class="adhd-yuki-status"></div>
        </div>

        <div class="adhd-yuki-roadmap">
            已就绪：悬浮球 + 自定义图标<br />
            下一步接入：行距/段间距 → 双模式阅读尺/整段聚光灯 → 中文随机加粗
        </div>
    `;

  document.body.append(fab, backdrop, panel);

  // 3. 初始化图标与位置
  const closeBtn = panel.querySelector('.adhd-yuki-close');
  const iconInput = panel.querySelector('#adhd-yuki-icon-input');
  const previewImg = panel.querySelector('#adhd-yuki-preview-img');
  const previewFallback = panel.querySelector('#adhd-yuki-preview-fallback');
  const saveIconBtn = panel.querySelector('#adhd-yuki-save-icon');
  const resetIconBtn = panel.querySelector('#adhd-yuki-reset-icon');
  const statusEl = panel.querySelector('#adhd-yuki-status');

  function setStatus(text, isError = false) {
    statusEl.textContent = text;
    statusEl.classList.toggle('is-error', isError);
  }

  function refreshIcons(url) {
    applyImage(fabImg, fabFallback, url);
    applyImage(previewImg, previewFallback, url);
  }

  iconInput.value = settings.iconUrl || DEFAULT_ICON_URL;
  refreshIcons(settings.iconUrl || DEFAULT_ICON_URL);
  positionFab(fab, settings);

  // 4. 面板开关逻辑
  function openPanel() {
    backdrop.classList.add('is-open');
    panel.classList.add('is-open');
  }

  function closePanel() {
    backdrop.classList.remove('is-open');
    panel.classList.remove('is-open');
  }

  function togglePanel() {
    if (panel.classList.contains('is-open')) {
      closePanel();
    } else {
      openPanel();
    }
  }

  backdrop.addEventListener('click', closePanel);
  closeBtn.addEventListener('click', closePanel);

  // 防止在输入框里打字时触发酒馆快捷键
  iconInput.addEventListener('keydown', e => {
    e.stopPropagation();
  });

  // 输入时实时预览图标
  iconInput.addEventListener('input', () => {
    const val = iconInput.value.trim();
    applyImage(previewImg, previewFallback, val || DEFAULT_ICON_URL);
    setStatus('');
  });

  // 保存自定义图标
  saveIconBtn.addEventListener('click', () => {
    const val = iconInput.value.trim();
    if (!val) {
      setStatus('请先粘贴图片链接，或点击“恢复默认”', true);
      return;
    }
    if (!isValidIconUrl(val)) {
      setStatus('链接格式不对，需要以 https:// 或 http:// 开头', true);
      return;
    }
    settings.iconUrl = val;
    refreshIcons(val);
    saveSettings();
    setStatus('已保存新图标！');
  });

  // 恢复默认图标
  resetIconBtn.addEventListener('click', () => {
    settings.iconUrl = DEFAULT_ICON_URL;
    iconInput.value = DEFAULT_ICON_URL;
    refreshIcons(DEFAULT_ICON_URL);
    saveSettings();
    setStatus('已恢复默认图标');
  });

  // 5. 悬浮球拖动 + 自动贴边（兼容手机触摸与电脑鼠标）
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let originLeft = 0;
  let originTop = 0;
  let moved = false;

  fab.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    const rect = fab.getBoundingClientRect();
    originLeft = rect.left;
    originTop = rect.top;
    moved = false;
    fab.classList.add('is-dragging');
    try {
      fab.setPointerCapture(pointerId);
    } catch {
      // 忽略不支持的情况
    }
  });

  fab.addEventListener('pointermove', e => {
    if (e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!moved && Math.hypot(dx, dy) > 6) {
      moved = true;
    }
    if (!moved) return;

    const maxLeft = Math.max(EDGE_MARGIN, window.innerWidth - FAB_SIZE - EDGE_MARGIN);
    const maxTop = Math.max(EDGE_MARGIN, window.innerHeight - FAB_SIZE - EDGE_MARGIN);
    fab.style.left = `${clamp(originLeft + dx, EDGE_MARGIN, maxLeft)}px`;
    fab.style.top = `${clamp(originTop + dy, EDGE_MARGIN, maxTop)}px`;
  });

  function endDrag(e) {
    if (e.pointerId !== pointerId) return;
    fab.classList.remove('is-dragging');
    try {
      fab.releasePointerCapture(pointerId);
    } catch {
      // 忽略
    }
    pointerId = null;

    if (!moved) {
      togglePanel();
      return;
    }

    const rect = fab.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    settings.fabSide = centerX < window.innerWidth / 2 ? 'left' : 'right';
    settings.fabYRatio = clamp(centerY / window.innerHeight, 0.08, 0.92);
    positionFab(fab, settings);
    saveSettings();
  }

  fab.addEventListener('pointerup', endDrag);
  fab.addEventListener('pointercancel', endDrag);

  // 手机旋转或键盘弹出时防止球跑出屏幕
  window.addEventListener('resize', () => {
    positionFab(fab, settings);
  });
}

const { eventSource, event_types } = SillyTavern.getContext();
eventSource.on(event_types.APP_READY, initExtension);

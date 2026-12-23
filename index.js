const MODULE_NAME = 'adhd_reader_yuki';
const DEFAULT_ICON_URL = 'https://pub-48dc71658f41402c99bcd8033a8a0b60.r2.dev/a51809f2clccf6be3ed8afdbc8009f8a.png';
const DEFAULT_RULER_COLOR = '#2d2322';
const EDGE_MARGIN = 8;
const FAB_SIZE = 52;

const DEFAULT_SETTINGS = Object.freeze({
    iconUrl: DEFAULT_ICON_URL,
    fabOpacity: 0.85,
    fabSide: 'right',
    fabYRatio: 0.65,
    spacingEnabled: false,
    lineHeight: 1.85,
    paraGap: 1.0,
    focusEnabled: false,
    focusMode: 'paragraph', // 'paragraph' | 'ruler'
    rulerColor: DEFAULT_RULER_COLOR,
    rulerHeight: 96,
    rulerPosition: 50, // %
    dimOpacity: 0.52,
    bottomPadEnabled: true,
    paraAutoFollow: true,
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

function normalizeHexColor(hex, fallback = DEFAULT_RULER_COLOR) {
    const clean = String(hex || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(clean)) return clean.toLowerCase();
    return fallback;
}

function hexToRgbString(hex) {
    const clean = normalizeHexColor(hex).slice(1);
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `${r}, ${g}, ${b}`;
}

function applyImage(containerEl, imgEl, fallbackEl, url) {
    const cleanUrl = (url || '').trim();
    if (!isValidIconUrl(cleanUrl)) {
        imgEl.style.display = 'none';
        imgEl.removeAttribute('src');
        if (fallbackEl) fallbackEl.style.display = 'flex';
        if (containerEl) containerEl.classList.add('is-fallback');
        return;
    }

    if (imgEl.getAttribute('src') === cleanUrl && imgEl.complete && imgEl.naturalWidth > 0) {
        imgEl.style.display = 'block';
        if (fallbackEl) fallbackEl.style.display = 'none';
        if (containerEl) containerEl.classList.remove('is-fallback');
        return;
    }

    imgEl.onload = () => {
        imgEl.style.display = 'block';
        if (fallbackEl) fallbackEl.style.display = 'none';
        if (containerEl) containerEl.classList.remove('is-fallback');
    };
    imgEl.onerror = () => {
        imgEl.style.display = 'none';
        if (fallbackEl) fallbackEl.style.display = 'flex';
        if (containerEl) containerEl.classList.add('is-fallback');
    };
    imgEl.src = cleanUrl;
}

function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
}

function applyFabOpacity(settings) {
    const opacity = clamp(Number(settings.fabOpacity ?? DEFAULT_SETTINGS.fabOpacity), 0.15, 1);
    document.documentElement.style.setProperty('--adhd-yuki-fab-opacity', String(opacity));
}

function applySpacing(settings, suspended = false) {
    const root = document.documentElement;
    root.style.setProperty('--adhd-yuki-line-height', String(settings.lineHeight));
    root.style.setProperty('--adhd-yuki-para-gap', `${settings.paraGap}em`);
    document.body.classList.toggle('adhd-yuki-spacing-on', !suspended && Boolean(settings.spacingEnabled));
}

function positionFab(fab, settings) {
    const maxTop = Math.max(EDGE_MARGIN, window.innerHeight - FAB_SIZE - EDGE_MARGIN);
    const maxLeft = Math.max(EDGE_MARGIN, window.innerWidth - FAB_SIZE - EDGE_MARGIN);
    const top = clamp(window.innerHeight * settings.fabYRatio - FAB_SIZE / 2, EDGE_MARGIN, maxTop);
    const left = settings.fabSide === 'left' ? EDGE_MARGIN : maxLeft;

    fab.style.top = `${top}px`;
    fab.style.left = `${left}px`;
}

function isAnyDrawerOpen() {
    const openEls = document.querySelectorAll('.drawer-content.openDrawer, #right-nav-panel.openDrawer, #left-nav-panel.openDrawer');
    for (const el of openEls) {
        if (el.closest('#adhd-yuki-panel')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) return true;
    }
    return false;
}

function isWelcomeScreen() {
    const chatEl = document.getElementById('chat');
    if (!chatEl) return true;

    const welcomeEl = chatEl.querySelector('.welcomePanel');
    if (welcomeEl) {
        const rect = welcomeEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) return true;
    }

    const ctx = SillyTavern.getContext();
    const hasChar = ctx.characterId !== undefined && ctx.characterId !== null && ctx.characterId !== '';
    const hasGroup = Boolean(ctx.groupId);
    if (!hasChar && !hasGroup) return true;

    return false;
}

function initExtension() {
    if (document.getElementById('adhd-yuki-fab')) return;

    const settings = getSettings();
    applyFabOpacity(settings);

    let isTyping = false;
    let isSuspended = false;
    let focusedPara = null;
    let manualTapUntil = 0;
    let rafId = null;
    let envRafId = null;
    let blurTimer = null;

    // 1. 阅读尺遮罩 DOM
    const rulerOverlay = document.createElement('div');
    rulerOverlay.id = 'adhd-yuki-ruler';
    rulerOverlay.innerHTML = `
        <div id="adhd-yuki-ruler-top" class="adhd-yuki-ruler-part"></div>
        <div id="adhd-yuki-ruler-bottom" class="adhd-yuki-ruler-part"></div>
    `;
    const rulerTop = rulerOverlay.querySelector('#adhd-yuki-ruler-top');
    const rulerBottom = rulerOverlay.querySelector('#adhd-yuki-ruler-bottom');

    // 2. 纯 PNG 悬浮图标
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

    // 3. 遮罩与设置面板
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
            <div class="adhd-yuki-section-head">
                <span class="adhd-yuki-section-title">专注高亮</span>
                <label class="adhd-yuki-switch" aria-label="启用专注高亮">
                    <input type="checkbox" id="adhd-yuki-focus-toggle" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>

            <div class="adhd-yuki-segmented" role="tablist" aria-label="专注模式">
                <button type="button" class="adhd-yuki-seg-btn" data-mode="paragraph">整段聚光</button>
                <button type="button" class="adhd-yuki-seg-btn" data-mode="ruler">阅读尺</button>
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <label class="adhd-yuki-label" for="adhd-yuki-dim-opacity">压暗深度</label>
                    <span id="adhd-yuki-dim-opacity-val" class="adhd-yuki-value"></span>
                </div>
                <input
                    id="adhd-yuki-dim-opacity"
                    class="adhd-yuki-range"
                    type="range"
                    min="0.15"
                    max="0.85"
                    step="0.05"
                />
            </div>

            <div id="adhd-yuki-para-controls">
                <div class="adhd-yuki-toggle-row">
                    <label class="adhd-yuki-label" for="adhd-yuki-para-follow">随滑动自动切换</label>
                    <label class="adhd-yuki-switch">
                        <input type="checkbox" id="adhd-yuki-para-follow" />
                        <span class="adhd-yuki-switch-track"></span>
                    </label>
                </div>
                <div class="adhd-yuki-hint">轻点聊天中任意一段，即可单独点亮该段。</div>
            </div>

            <div id="adhd-yuki-ruler-controls">
                <div class="adhd-yuki-control-meta">
                    <label class="adhd-yuki-label" for="adhd-yuki-ruler-color">压暗颜色</label>
                </div>
                <div class="adhd-yuki-color-row">
                    <input
                        id="adhd-yuki-ruler-color"
                        class="adhd-yuki-color-picker"
                        type="color"
                        aria-label="选择阅读尺压暗颜色"
                    />
                    <div id="adhd-yuki-ruler-color-hex" class="adhd-yuki-color-hex"></div>
                    <button type="button" id="adhd-yuki-reset-ruler-color" class="adhd-yuki-color-reset">默认色</button>
                </div>

                <div class="adhd-yuki-control">
                    <div class="adhd-yuki-control-meta">
                        <label class="adhd-yuki-label" for="adhd-yuki-ruler-height">亮带高度</label>
                        <span id="adhd-yuki-ruler-height-val" class="adhd-yuki-value"></span>
                    </div>
                    <input
                        id="adhd-yuki-ruler-height"
                        class="adhd-yuki-range"
                        type="range"
                        min="36"
                        max="280"
                        step="4"
                    />
                </div>

                <div class="adhd-yuki-control">
                    <div class="adhd-yuki-control-meta">
                        <label class="adhd-yuki-label" for="adhd-yuki-ruler-pos">亮带位置</label>
                        <span id="adhd-yuki-ruler-pos-val" class="adhd-yuki-value"></span>
                    </div>
                    <input
                        id="adhd-yuki-ruler-pos"
                        class="adhd-yuki-range"
                        type="range"
                        min="20"
                        max="85"
                        step="1"
                    />
                </div>

                <div class="adhd-yuki-toggle-row">
                    <label class="adhd-yuki-label" for="adhd-yuki-bottom-pad">底部留白（打字自动收起）</label>
                    <label class="adhd-yuki-switch">
                        <input type="checkbox" id="adhd-yuki-bottom-pad" />
                        <span class="adhd-yuki-switch-track"></span>
                    </label>
                </div>
            </div>
        </div>

        <div class="adhd-yuki-section">
            <div class="adhd-yuki-section-head">
                <span class="adhd-yuki-section-title">排版间距</span>
                <label class="adhd-yuki-switch" aria-label="启用排版间距">
                    <input type="checkbox" id="adhd-yuki-spacing-toggle" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <label class="adhd-yuki-label" for="adhd-yuki-line-height">行间距</label>
                    <span id="adhd-yuki-line-height-val" class="adhd-yuki-value"></span>
                </div>
                <input
                    id="adhd-yuki-line-height"
                    class="adhd-yuki-range"
                    type="range"
                    min="1.2"
                    max="2.8"
                    step="0.05"
                />
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <label class="adhd-yuki-label" for="adhd-yuki-para-gap">段间距</label>
                    <span id="adhd-yuki-para-gap-val" class="adhd-yuki-value"></span>
                </div>
                <input
                    id="adhd-yuki-para-gap"
                    class="adhd-yuki-range"
                    type="range"
                    min="0"
                    max="4.0"
                    step="0.1"
                />
            </div>

            <button type="button" id="adhd-yuki-reset-spacing" class="adhd-yuki-btn is-full">恢复默认间距</button>
        </div>

        <div class="adhd-yuki-section">
            <div class="adhd-yuki-section-head">
                <span class="adhd-yuki-section-title">悬浮图标</span>
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <label class="adhd-yuki-label" for="adhd-yuki-fab-opacity">图标透明度</label>
                    <span id="adhd-yuki-fab-opacity-val" class="adhd-yuki-value"></span>
                </div>
                <input
                    id="adhd-yuki-fab-opacity"
                    class="adhd-yuki-range"
                    type="range"
                    min="0.15"
                    max="1"
                    step="0.05"
                />
            </div>

            <div class="adhd-yuki-icon-row">
                <div class="adhd-yuki-preview" id="adhd-yuki-preview-box">
                    <img id="adhd-yuki-preview-img" alt="图标预览" />
                    <span id="adhd-yuki-preview-fallback">A</span>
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

        <div class="adhd-yuki-footer-note">
            下一步：中文随机加粗 · 仅在聊天页面自动启用
        </div>
    `;

    document.body.append(rulerOverlay, fab, backdrop, panel);

    // 4. 获取控件引用
    const closeBtn = panel.querySelector('.adhd-yuki-close');

    const focusToggle = panel.querySelector('#adhd-yuki-focus-toggle');
    const segBtns = Array.from(panel.querySelectorAll('.adhd-yuki-seg-btn'));
    const dimOpacityInput = panel.querySelector('#adhd-yuki-dim-opacity');
    const dimOpacityVal = panel.querySelector('#adhd-yuki-dim-opacity-val');
    const rulerControls = panel.querySelector('#adhd-yuki-ruler-controls');
    const paraControls = panel.querySelector('#adhd-yuki-para-controls');
    const rulerColorInput = panel.querySelector('#adhd-yuki-ruler-color');
    const rulerColorHex = panel.querySelector('#adhd-yuki-ruler-color-hex');
    const resetRulerColorBtn = panel.querySelector('#adhd-yuki-reset-ruler-color');
    const rulerHeightInput = panel.querySelector('#adhd-yuki-ruler-height');
    const rulerHeightVal = panel.querySelector('#adhd-yuki-ruler-height-val');
    const rulerPosInput = panel.querySelector('#adhd-yuki-ruler-pos');
    const rulerPosVal = panel.querySelector('#adhd-yuki-ruler-pos-val');
    const bottomPadInput = panel.querySelector('#adhd-yuki-bottom-pad');
    const paraFollowInput = panel.querySelector('#adhd-yuki-para-follow');

    const spacingToggle = panel.querySelector('#adhd-yuki-spacing-toggle');
    const lineHeightInput = panel.querySelector('#adhd-yuki-line-height');
    const lineHeightVal = panel.querySelector('#adhd-yuki-line-height-val');
    const paraGapInput = panel.querySelector('#adhd-yuki-para-gap');
    const paraGapVal = panel.querySelector('#adhd-yuki-para-gap-val');
    const resetSpacingBtn = panel.querySelector('#adhd-yuki-reset-spacing');

    const fabOpacityInput = panel.querySelector('#adhd-yuki-fab-opacity');
    const fabOpacityVal = panel.querySelector('#adhd-yuki-fab-opacity-val');
    const iconInput = panel.querySelector('#adhd-yuki-icon-input');
    const previewBox = panel.querySelector('#adhd-yuki-preview-box');
    const previewImg = panel.querySelector('#adhd-yuki-preview-img');
    const previewFallback = panel.querySelector('#adhd-yuki-preview-fallback');
    const saveIconBtn = panel.querySelector('#adhd-yuki-save-icon');
    const resetIconBtn = panel.querySelector('#adhd-yuki-reset-icon');
    const statusEl = panel.querySelector('#adhd-yuki-status');

    function setStatus(text, isError = false) {
        statusEl.textContent = text;
        statusEl.classList.toggle('is-error', isError);
    }

    function openPanel() {
        if (isSuspended) return;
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

    // 5. 专注高亮核心逻辑
    function getChatEl() {
        return document.getElementById('chat');
    }

    function clearFocusedParagraph() {
        if (focusedPara) {
            focusedPara.classList.remove('adhd-yuki-focused');
            focusedPara = null;
        }
        document.querySelectorAll('#chat .mes_text p.adhd-yuki-focused').forEach((el) => {
            el.classList.remove('adhd-yuki-focused');
        });
    }

    function setFocusedParagraph(el) {
        if (!el || el === focusedPara) return;
        clearFocusedParagraph();
        el.classList.add('adhd-yuki-focused');
        focusedPara = el;
    }

    function pickParagraphNearCenter() {
        const chatEl = getChatEl();
        if (!chatEl || isSuspended) return;

        const paras = Array.from(chatEl.querySelectorAll('.mes_text p'));
        if (!paras.length) return;

        const chatRect = chatEl.getBoundingClientRect();
        if (chatRect.height <= 0) return;

        const maxScroll = Math.max(0, chatEl.scrollHeight - chatEl.clientHeight);
        if (maxScroll > 0 && maxScroll - chatEl.scrollTop <= 10) {
            for (let i = paras.length - 1; i >= 0; i -= 1) {
                const r = paras[i].getBoundingClientRect();
                if (r.height > 0 && r.bottom > chatRect.top) {
                    setFocusedParagraph(paras[i]);
                    return;
                }
            }
        }

        const targetY = chatRect.top + chatRect.height * 0.45;
        let bestEl = null;
        let bestDist = Infinity;

        for (const p of paras) {
            const rect = p.getBoundingClientRect();
            if (rect.height <= 0) continue;
            if (rect.bottom < chatRect.top || rect.top > chatRect.bottom) continue;

            if (rect.top <= targetY && rect.bottom >= targetY) {
                bestEl = p;
                break;
            }
            const center = rect.top + rect.height / 2;
            const dist = Math.abs(center - targetY);
            if (dist < bestDist) {
                bestDist = dist;
                bestEl = p;
            }
        }

        if (bestEl) {
            setFocusedParagraph(bestEl);
        }
    }

    function updateRulerGeometry(instant = false) {
        const chatEl = getChatEl();
        if (!chatEl || isSuspended || !settings.focusEnabled || settings.focusMode !== 'ruler') {
            rulerOverlay.classList.remove('is-active');
            document.documentElement.style.setProperty('--adhd-yuki-bottom-pad', '0px');
            return;
        }

        const rect = chatEl.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
            rulerOverlay.classList.remove('is-active');
            return;
        }

        rulerOverlay.style.top = `${rect.top}px`;
        rulerOverlay.style.left = `${rect.left}px`;
        rulerOverlay.style.width = `${rect.width}px`;
        rulerOverlay.style.height = `${rect.height}px`;
        rulerOverlay.classList.add('is-active');

        const bandH = Math.min(settings.rulerHeight, Math.max(24, rect.height - 8));
        const defaultCenterY = rect.height * (settings.rulerPosition / 100);
        let centerY = defaultCenterY;

        if (!settings.bottomPadEnabled) {
            const maxScroll = Math.max(0, chatEl.scrollHeight - chatEl.clientHeight);
            if (maxScroll > 0 && maxScroll - chatEl.scrollTop <= 6) {
                centerY = rect.height - bandH / 2 - 8;
            }
        }

        const topHeight = clamp(centerY - bandH / 2, 0, Math.max(0, rect.height - bandH));
        const bottomTop = clamp(topHeight + bandH, 0, rect.height);

        rulerTop.classList.toggle('is-instant', instant);
        rulerBottom.classList.toggle('is-instant', instant);
        rulerTop.style.height = `${topHeight}px`;
        rulerBottom.style.top = `${bottomTop}px`;

        const neededPad = Math.max(0, Math.round(rect.height - (topHeight + bandH / 2) + 20));
        document.documentElement.style.setProperty('--adhd-yuki-bottom-pad', `${neededPad}px`);
    }

    function applyFocus(instant = false) {
        const root = document.documentElement;
        const colorHex = normalizeHexColor(settings.rulerColor);
        const dimOpacity = clamp(Number(settings.dimOpacity) || 0.52, 0.15, 0.85);
        const paraDim = clamp(1 - dimOpacity, 0.12, 0.85);

        root.style.setProperty('--adhd-yuki-dim-rgb', hexToRgbString(colorHex));
        root.style.setProperty('--adhd-yuki-dim-opacity', String(dimOpacity));
        root.style.setProperty('--adhd-yuki-para-dim', String(paraDim));

        const rulerActive = !isSuspended && Boolean(settings.focusEnabled && settings.focusMode === 'ruler');
        const paraActive = !isSuspended && Boolean(settings.focusEnabled && settings.focusMode === 'paragraph');

        document.body.classList.toggle('adhd-yuki-typing', isTyping);
        document.body.classList.toggle('adhd-yuki-bottom-pad-on', rulerActive && Boolean(settings.bottomPadEnabled));
        document.body.classList.toggle('adhd-yuki-para-focus', paraActive);

        if (rulerActive) {
            clearFocusedParagraph();
            updateRulerGeometry(instant);
        } else {
            rulerOverlay.classList.remove('is-active');
            root.style.setProperty('--adhd-yuki-bottom-pad', '0px');
        }

        if (paraActive) {
            if (!focusedPara || !document.body.contains(focusedPara)) {
                pickParagraphNearCenter();
            }
        } else {
            clearFocusedParagraph();
        }
    }

    function syncEnvironmentState(instant = true) {
        const nextSuspended = isWelcomeScreen() || isAnyDrawerOpen();
        if (nextSuspended !== isSuspended) {
            isSuspended = nextSuspended;
            fab.classList.toggle('is-suspended', isSuspended);
            if (isSuspended) {
                closePanel();
            } else {
                positionFab(fab, settings);
            }
        }

        applySpacing(settings, isSuspended);
        applyFocus(instant);
    }

    function scheduleEnvironmentCheck() {
        if (envRafId !== null) return;
        envRafId = requestAnimationFrame(() => {
            envRafId = null;
            syncEnvironmentState(true);
        });
    }

    function scheduleScrollUpdate() {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(() => {
            rafId = null;
            if (isSuspended || !settings.focusEnabled) return;
            if (settings.focusMode === 'ruler') {
                updateRulerGeometry(false);
            } else if (settings.focusMode === 'paragraph' && settings.paraAutoFollow) {
                if (Date.now() >= manualTapUntil) {
                    pickParagraphNearCenter();
                }
            }
        });
    }

    function bindChatScrollListener() {
        const chatEl = getChatEl();
        if (!chatEl || chatEl.dataset.adhdYukiBound === '1') return;
        chatEl.dataset.adhdYukiBound = '1';

        chatEl.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
        chatEl.addEventListener('click', (e) => {
            if (isSuspended || !settings.focusEnabled || settings.focusMode !== 'paragraph') return;
            if (e.target.closest('a, button, input, textarea, select')) return;
            const para = e.target.closest('.mes_text p');
            if (!para || !chatEl.contains(para)) return;
            manualTapUntil = Date.now() + 400;
            setFocusedParagraph(para);
        });
    }

    // 监听顶部抽屉与欢迎页面变化
    function observeEnvironment() {
        const drawerObserver = new MutationObserver(scheduleEnvironmentCheck);
        const topHolder = document.getElementById('top-settings-holder');
        if (topHolder) {
            drawerObserver.observe(topHolder, { subtree: true, attributes: true, attributeFilter: ['class'] });
        }
        ['left-nav-panel', 'right-nav-panel'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) {
                drawerObserver.observe(el, { attributes: true, attributeFilter: ['class'] });
            }
        });

        const chatEl = getChatEl();
        if (chatEl) {
            const chatObserver = new MutationObserver(scheduleEnvironmentCheck);
            chatObserver.observe(chatEl, { childList: true });
        }
    }

    // 监听打字状态（#send_textarea 聚焦时收起底部留白）
    document.addEventListener('focusin', (e) => {
        if (e.target && e.target.id === 'send_textarea') {
            if (blurTimer) {
                clearTimeout(blurTimer);
                blurTimer = null;
            }
            isTyping = true;
            document.body.classList.add('adhd-yuki-typing');
            requestAnimationFrame(() => updateRulerGeometry(true));
        }
    });

    document.addEventListener('focusout', (e) => {
        if (e.target && e.target.id === 'send_textarea') {
            if (blurTimer) clearTimeout(blurTimer);
            blurTimer = setTimeout(() => {
                blurTimer = null;
                isTyping = false;
                document.body.classList.remove('adhd-yuki-typing');
                applyFocus(true);
            }, 180);
        }
    });

    // 6. 同步 UI 状态
    function syncFocusUI() {
        const colorHex = normalizeHexColor(settings.rulerColor);
        focusToggle.checked = Boolean(settings.focusEnabled);
        segBtns.forEach((btn) => {
            btn.classList.toggle('is-active', btn.dataset.mode === settings.focusMode);
        });
        dimOpacityInput.value = String(settings.dimOpacity);
        dimOpacityVal.textContent = `${Math.round(settings.dimOpacity * 100)}%`;

        rulerColorInput.value = colorHex;
        rulerColorHex.textContent = colorHex;
        rulerHeightInput.value = String(settings.rulerHeight);
        rulerHeightVal.textContent = `${Math.round(settings.rulerHeight)}px`;
        rulerPosInput.value = String(settings.rulerPosition);
        rulerPosVal.textContent = `${Math.round(settings.rulerPosition)}%`;
        bottomPadInput.checked = Boolean(settings.bottomPadEnabled);
        paraFollowInput.checked = Boolean(settings.paraAutoFollow);

        rulerControls.classList.toggle('adhd-yuki-hidden', settings.focusMode !== 'ruler');
        paraControls.classList.toggle('adhd-yuki-hidden', settings.focusMode !== 'paragraph');
    }

    function syncSpacingUI() {
        spacingToggle.checked = Boolean(settings.spacingEnabled);
        lineHeightInput.value = String(settings.lineHeight);
        lineHeightVal.textContent = Number(settings.lineHeight).toFixed(2);
        paraGapInput.value = String(settings.paraGap);
        paraGapVal.textContent = `${Number(settings.paraGap).toFixed(1)}em`;
    }

    function syncFabUI() {
        const opacity = clamp(Number(settings.fabOpacity ?? DEFAULT_SETTINGS.fabOpacity), 0.15, 1);
        fabOpacityInput.value = String(opacity);
        fabOpacityVal.textContent = `${Math.round(opacity * 100)}%`;
    }

    function refreshIcons(url) {
        applyImage(fab, fabImg, fabFallback, url);
        applyImage(previewBox, previewImg, previewFallback, url);
    }

    bindChatScrollListener();
    observeEnvironment();
    syncFocusUI();
    syncSpacingUI();
    syncFabUI();
    iconInput.value = settings.iconUrl || DEFAULT_ICON_URL;
    refreshIcons(settings.iconUrl || DEFAULT_ICON_URL);
    positionFab(fab, settings);
    syncEnvironmentState(true);

    // 7. 面板开关
    backdrop.addEventListener('click', closePanel);
    closeBtn.addEventListener('click', closePanel);

    // 8. 专注高亮交互
    function enableFocusIfOff() {
        if (!settings.focusEnabled) {
            settings.focusEnabled = true;
            focusToggle.checked = true;
        }
    }

    focusToggle.addEventListener('change', () => {
        settings.focusEnabled = focusToggle.checked;
        applyFocus(true);
        saveSettings();
    });

    segBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            settings.focusMode = btn.dataset.mode === 'ruler' ? 'ruler' : 'paragraph';
            syncFocusUI();
            applyFocus(true);
            saveSettings();
        });
    });

    dimOpacityInput.addEventListener('input', () => {
        settings.dimOpacity = Number(dimOpacityInput.value);
        enableFocusIfOff();
        dimOpacityVal.textContent = `${Math.round(settings.dimOpacity * 100)}%`;
        applyFocus(true);
        saveSettings();
    });

    rulerColorInput.addEventListener('input', () => {
        settings.rulerColor = normalizeHexColor(rulerColorInput.value);
        rulerColorHex.textContent = settings.rulerColor;
        enableFocusIfOff();
        applyFocus(true);
        saveSettings();
    });

    resetRulerColorBtn.addEventListener('click', () => {
        settings.rulerColor = DEFAULT_RULER_COLOR;
        rulerColorInput.value = DEFAULT_RULER_COLOR;
        rulerColorHex.textContent = DEFAULT_RULER_COLOR;
        applyFocus(true);
        saveSettings();
    });

    rulerHeightInput.addEventListener('input', () => {
        settings.rulerHeight = Number(rulerHeightInput.value);
        enableFocusIfOff();
        rulerHeightVal.textContent = `${Math.round(settings.rulerHeight)}px`;
        applyFocus(true);
        saveSettings();
    });

    rulerPosInput.addEventListener('input', () => {
        settings.rulerPosition = Number(rulerPosInput.value);
        enableFocusIfOff();
        rulerPosVal.textContent = `${Math.round(settings.rulerPosition)}%`;
        applyFocus(true);
        saveSettings();
    });

    bottomPadInput.addEventListener('change', () => {
        settings.bottomPadEnabled = bottomPadInput.checked;
        applyFocus(true);
        saveSettings();
    });

    paraFollowInput.addEventListener('change', () => {
        settings.paraAutoFollow = paraFollowInput.checked;
        if (settings.paraAutoFollow) {
            pickParagraphNearCenter();
        }
        saveSettings();
    });

    // 9. 排版间距交互
    spacingToggle.addEventListener('change', () => {
        settings.spacingEnabled = spacingToggle.checked;
        applySpacing(settings, isSuspended);
        saveSettings();
    });

    lineHeightInput.addEventListener('input', () => {
        settings.lineHeight = Number(lineHeightInput.value);
        if (!settings.spacingEnabled) {
            settings.spacingEnabled = true;
            spacingToggle.checked = true;
        }
        lineHeightVal.textContent = settings.lineHeight.toFixed(2);
        applySpacing(settings, isSuspended);
        saveSettings();
    });

    paraGapInput.addEventListener('input', () => {
        settings.paraGap = Number(paraGapInput.value);
        if (!settings.spacingEnabled) {
            settings.spacingEnabled = true;
            spacingToggle.checked = true;
        }
        paraGapVal.textContent = `${settings.paraGap.toFixed(1)}em`;
        applySpacing(settings, isSuspended);
        saveSettings();
    });

    resetSpacingBtn.addEventListener('click', () => {
        settings.lineHeight = DEFAULT_SETTINGS.lineHeight;
        settings.paraGap = DEFAULT_SETTINGS.paraGap;
        syncSpacingUI();
        applySpacing(settings, isSuspended);
        saveSettings();
    });

    // 10. 图标与透明度交互
    fabOpacityInput.addEventListener('input', () => {
        settings.fabOpacity = Number(fabOpacityInput.value);
        fabOpacityVal.textContent = `${Math.round(settings.fabOpacity * 100)}%`;
        applyFabOpacity(settings);
        saveSettings();
    });

    iconInput.addEventListener('keydown', (e) => {
        e.stopPropagation();
    });

    iconInput.addEventListener('input', () => {
        const val = iconInput.value.trim();
        applyImage(previewBox, previewImg, previewFallback, val || DEFAULT_ICON_URL);
        setStatus('');
    });

    saveIconBtn.addEventListener('click', () => {
        const val = iconInput.value.trim();
        if (!val) {
            setStatus('请先粘贴图片链接，或点击恢复默认', true);
            return;
        }
        if (!isValidIconUrl(val)) {
            setStatus('链接格式不正确，需要以 https:// 或 http:// 开头', true);
            return;
        }
        settings.iconUrl = val;
        refreshIcons(val);
        saveSettings();
        setStatus('已保存');
    });

    resetIconBtn.addEventListener('click', () => {
        settings.iconUrl = DEFAULT_ICON_URL;
        iconInput.value = DEFAULT_ICON_URL;
        refreshIcons(DEFAULT_ICON_URL);
        saveSettings();
        setStatus('已恢复默认图标');
    });

    // 11. 悬浮图标拖动与贴边
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let originLeft = 0;
    let originTop = 0;
    let moved = false;

    fab.addEventListener('pointerdown', (e) => {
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

    fab.addEventListener('pointermove', (e) => {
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

    // 12. 视口变化与酒馆事件同步
    function handleViewportChange() {
        positionFab(fab, settings);
        scheduleEnvironmentCheck();
    }

    window.addEventListener('resize', handleViewportChange);
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', handleViewportChange);
        window.visualViewport.addEventListener('scroll', handleViewportChange);
    }

    const { eventSource, event_types } = SillyTavern.getContext();
    const refreshAfterRender = () => {
        bindChatScrollListener();
        scheduleEnvironmentCheck();
    };

    eventSource.on(event_types.CHAT_CHANGED, refreshAfterRender);
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, refreshAfterRender);
    eventSource.on(event_types.USER_MESSAGE_RENDERED, refreshAfterRender);
    eventSource.on(event_types.MESSAGE_SWIPED, refreshAfterRender);
}

const { eventSource, event_types } = SillyTavern.getContext();
eventSource.on(event_types.APP_READY, initExtension);
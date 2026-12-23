const MODULE_NAME = 'adhd_reader_yuki';
const DEFAULT_ICON_URL = 'https://pub-48dc71658f41402c99bcd8033a8a0b60.r2.dev/a51809f2clccf6be3ed8afdbc8009f8a.png';
const DEFAULT_RULER_COLOR = '#2d2322';
const EDGE_MARGIN = 8;

const SKIP_BOLD_TAGS = new Set([
    'SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA', 'INPUT', 'BUTTON', 'SELECT',
    'STRONG', 'B', 'RT', 'RP',
]);
const CJK_CHAR_RE = /[\u4e00-\u9fff]/;

const DEFAULT_SETTINGS = Object.freeze({
    extensionEnabled: true,
    fabEnabled: true,
    fabSize: 38,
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
    paraCount: 1,
    boldEnabled: false,
    boldRatio: 0.25,
    boldSeed: 1,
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

function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
}

function getFabSize(settings) {
    return clamp(Number(settings.fabSize ?? DEFAULT_SETTINGS.fabSize), 24, 64);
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

function applyFabStyle(settings) {
    const opacity = clamp(Number(settings.fabOpacity ?? DEFAULT_SETTINGS.fabOpacity), 0.15, 1);
    const size = getFabSize(settings);
    document.documentElement.style.setProperty('--adhd-yuki-fab-opacity', String(opacity));
    document.documentElement.style.setProperty('--adhd-yuki-fab-size', `${size}px`);
}

function applySpacing(settings, active) {
    const root = document.documentElement;
    root.style.setProperty('--adhd-yuki-line-height', String(settings.lineHeight));
    root.style.setProperty('--adhd-yuki-para-gap', `${settings.paraGap}em`);
    document.body.classList.toggle('adhd-yuki-spacing-on', active && Boolean(settings.spacingEnabled));
}

function positionFab(fab, settings) {
    const size = getFabSize(settings);
    const maxTop = Math.max(EDGE_MARGIN, window.innerHeight - size - EDGE_MARGIN);
    const maxLeft = Math.max(EDGE_MARGIN, window.innerWidth - size - EDGE_MARGIN);
    const top = clamp(window.innerHeight * settings.fabYRatio - size / 2, EDGE_MARGIN, maxTop);
    const left = settings.fabSide === 'left' ? EDGE_MARGIN : maxLeft;

    fab.style.top = `${top}px`;
    fab.style.left = `${left}px`;
}

/* ===== 中文随机加粗（固定种子不闪烁，关闭即完全还原） ===== */
function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function rand01(baseSeed, nodeIdx, charIdx) {
    let x = (baseSeed + Math.imul(nodeIdx + 1, 0x9e3779b1) + Math.imul(charIdx + 1, 0x85ebca6b)) >>> 0;
    x ^= x >>> 16;
    x = Math.imul(x, 0x7feb352d) >>> 0;
    x ^= x >>> 15;
    x = Math.imul(x, 0x846ca68b) >>> 0;
    x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
}

function unwrapBoldInContainer(container) {
    const spans = container.querySelectorAll('span.adhd-yuki-bold');
    if (spans.length === 0) {
        delete container.dataset.adhdYukiBoldKey;
        return;
    }
    const parents = new Set();
    for (const span of spans) {
        const parent = span.parentNode;
        if (!parent) continue;
        parents.add(parent);
        parent.replaceChild(document.createTextNode(span.textContent || ''), span);
    }
    for (const parent of parents) {
        parent.normalize();
    }
    delete container.dataset.adhdYukiBoldKey;
}

function shouldSkipTextNode(node, rootEl) {
    let cur = node.parentElement;
    while (cur && cur !== rootEl) {
        if (SKIP_BOLD_TAGS.has(cur.tagName)) return true;
        if (cur.classList && cur.classList.contains('adhd-yuki-bold')) return true;
        cur = cur.parentElement;
    }
    return false;
}

function applyBoldToMessageText(mesText, settings, force = false) {
    const ratio = clamp(Number(settings.boldRatio ?? DEFAULT_SETTINGS.boldRatio), 0.1, 0.5);
    const seed = Number(settings.boldSeed ?? DEFAULT_SETTINGS.boldSeed);
    const key = `${ratio.toFixed(2)}:${seed}`;

    if (!force && mesText.dataset.adhdYukiBoldKey === key) return;

    unwrapBoldInContainer(mesText);

    const mesEl = mesText.closest('.mes');
    const mesId = mesEl ? (mesEl.getAttribute('mesid') || '0') : '0';
    const baseSeed = hashString(`${seed}|${mesId}|${mesText.textContent.length}`);

    const walker = document.createTreeWalker(mesText, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let current = walker.nextNode();
    while (current) {
        if (current.nodeValue && CJK_CHAR_RE.test(current.nodeValue) && !shouldSkipTextNode(current, mesText)) {
            textNodes.push(current);
        }
        current = walker.nextNode();
    }

    textNodes.forEach((node, nodeIdx) => {
        const text = node.nodeValue;
        const frag = document.createDocumentFragment();
        let buffer = '';
        let bufferBold = false;
        let hasAnyBold = false;

        const flush = () => {
            if (!buffer) return;
            if (bufferBold) {
                const span = document.createElement('span');
                span.className = 'adhd-yuki-bold';
                span.textContent = buffer;
                frag.appendChild(span);
            } else {
                frag.appendChild(document.createTextNode(buffer));
            }
            buffer = '';
        };

        for (let i = 0; i < text.length; i += 1) {
            const ch = text[i];
            const isCjk = CJK_CHAR_RE.test(ch);
            const makeBold = isCjk && rand01(baseSeed, nodeIdx, i) < ratio;

            if (makeBold) hasAnyBold = true;
            if (i === 0) {
                bufferBold = makeBold;
                buffer = ch;
            } else if (makeBold === bufferBold) {
                buffer += ch;
            } else {
                flush();
                bufferBold = makeBold;
                buffer = ch;
            }
        }
        flush();

        if (hasAnyBold && node.parentNode) {
            node.parentNode.replaceChild(frag, node);
        }
    });

    mesText.dataset.adhdYukiBoldKey = key;
}

function applyBoldAll(settings, active, force = false) {
    const chatEl = document.getElementById('chat');
    if (!settings.extensionEnabled || !settings.boldEnabled) {
        document.body.classList.remove('adhd-yuki-bold-on');
        if (chatEl) {
            chatEl.querySelectorAll('.mes_text').forEach((el) => unwrapBoldInContainer(el));
        }
        return;
    }

    document.body.classList.toggle('adhd-yuki-bold-on', active);
    if (!active || !chatEl) return;

    chatEl.querySelectorAll('.mes_text').forEach((el) => {
        applyBoldToMessageText(el, settings, force);
    });
}

/* ===== 页面环境检测（仅在聊天页面自动生效） ===== */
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
    applyFabStyle(settings);

    let isTyping = false;
    let isSuspended = false;
    let focusedParas = [];
    let manualTapUntil = 0;
    let rafId = null;
    let envRafId = null;
    let blurTimer = null;

    function isReadingActive() {
        return Boolean(settings.extensionEnabled) && !isSuspended;
    }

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

    // 3. 遮罩与底部快捷设置面板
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
                <div class="adhd-yuki-control">
                    <div class="adhd-yuki-control-meta">
                        <label class="adhd-yuki-label" for="adhd-yuki-para-count">同时点亮段数</label>
                        <span id="adhd-yuki-para-count-val" class="adhd-yuki-value"></span>
                    </div>
                    <input
                        id="adhd-yuki-para-count"
                        class="adhd-yuki-range"
                        type="range"
                        min="1"
                        max="5"
                        step="1"
                    />
                </div>

                <div class="adhd-yuki-toggle-row">
                    <label class="adhd-yuki-label" for="adhd-yuki-para-follow">随滑动自动切换</label>
                    <label class="adhd-yuki-switch">
                        <input type="checkbox" id="adhd-yuki-para-follow" />
                        <span class="adhd-yuki-switch-track"></span>
                    </label>
                </div>
                <div class="adhd-yuki-hint">轻点聊天中任意一段，即可从该段起连续点亮。</div>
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
                <span class="adhd-yuki-section-title">中文随机加粗</span>
                <label class="adhd-yuki-switch" aria-label="启用中文随机加粗">
                    <input type="checkbox" id="adhd-yuki-bold-toggle" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <label class="adhd-yuki-label" for="adhd-yuki-bold-ratio">加粗比例</label>
                    <span id="adhd-yuki-bold-ratio-val" class="adhd-yuki-value"></span>
                </div>
                <input
                    id="adhd-yuki-bold-ratio"
                    class="adhd-yuki-range"
                    type="range"
                    min="0.1"
                    max="0.5"
                    step="0.05"
                />
            </div>

            <button type="button" id="adhd-yuki-bold-reroll" class="adhd-yuki-btn is-full">换一组加粗位置</button>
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
                    <label class="adhd-yuki-label" for="adhd-yuki-fab-size">图标大小</label>
                    <span id="adhd-yuki-fab-size-val" class="adhd-yuki-value"></span>
                </div>
                <input
                    id="adhd-yuki-fab-size"
                    class="adhd-yuki-range"
                    type="range"
                    min="24"
                    max="64"
                    step="2"
                />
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
    `;

    document.body.append(rulerOverlay, fab, backdrop, panel);

    // 4. 在酒馆“扩展”页挂载独立设置条目
    const extHost = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    let extCard = null;
    if (extHost && !document.getElementById('adhd-yuki-ext-settings')) {
        extCard = document.createElement('div');
        extCard.id = 'adhd-yuki-ext-settings';
        extCard.innerHTML = `
            <div class="inline-drawer">
                <div class="inline-drawer-toggle inline-drawer-header">
                    <b>ADHD-reader by yuki</b>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                </div>
                <div class="inline-drawer-content">
                    <div class="adhd-yuki-ext-body">
                        <div class="adhd-yuki-ext-row">
                            <span class="adhd-yuki-label">启用阅读辅助（总开关）</span>
                            <label class="adhd-yuki-switch">
                                <input type="checkbox" id="adhd-yuki-ext-master" />
                                <span class="adhd-yuki-switch-track"></span>
                            </label>
                        </div>
                        <div class="adhd-yuki-ext-row">
                            <span class="adhd-yuki-label">显示悬浮图标</span>
                            <label class="adhd-yuki-switch">
                                <input type="checkbox" id="adhd-yuki-ext-fab" />
                                <span class="adhd-yuki-switch-track"></span>
                            </label>
                        </div>
                        <div class="adhd-yuki-ext-row">
                            <span class="adhd-yuki-label">专注高亮</span>
                            <label class="adhd-yuki-switch">
                                <input type="checkbox" id="adhd-yuki-ext-focus" />
                                <span class="adhd-yuki-switch-track"></span>
                            </label>
                        </div>
                        <div class="adhd-yuki-ext-row">
                            <span class="adhd-yuki-label">中文随机加粗</span>
                            <label class="adhd-yuki-switch">
                                <input type="checkbox" id="adhd-yuki-ext-bold" />
                                <span class="adhd-yuki-switch-track"></span>
                            </label>
                        </div>
                        <div class="adhd-yuki-ext-row">
                            <span class="adhd-yuki-label">排版间距</span>
                            <label class="adhd-yuki-switch">
                                <input type="checkbox" id="adhd-yuki-ext-spacing" />
                                <span class="adhd-yuki-switch-track"></span>
                            </label>
                        </div>
                        <div class="adhd-yuki-ext-actions">
                            <button type="button" id="adhd-yuki-ext-reset-pos" class="adhd-yuki-btn is-full">重置悬浮图标位置</button>
                        </div>
                        <div class="adhd-yuki-ext-note">
                            隐藏悬浮图标后，已开启的阅读功能仍会在聊天页生效；随时可回到这里重新开启。
                        </div>
                    </div>
                </div>
            </div>
        `;
        extHost.appendChild(extCard);
    }

    // 5. 获取控件引用
    const closeBtn = panel.querySelector('.adhd-yuki-close');

    const focusToggle = panel.querySelector('#adhd-yuki-focus-toggle');
    const segBtns = Array.from(panel.querySelectorAll('.adhd-yuki-seg-btn'));
    const dimOpacityInput = panel.querySelector('#adhd-yuki-dim-opacity');
    const dimOpacityVal = panel.querySelector('#adhd-yuki-dim-opacity-val');
    const rulerControls = panel.querySelector('#adhd-yuki-ruler-controls');
    const paraControls = panel.querySelector('#adhd-yuki-para-controls');
    const paraCountInput = panel.querySelector('#adhd-yuki-para-count');
    const paraCountVal = panel.querySelector('#adhd-yuki-para-count-val');
    const paraFollowInput = panel.querySelector('#adhd-yuki-para-follow');
    const rulerColorInput = panel.querySelector('#adhd-yuki-ruler-color');
    const rulerColorHex = panel.querySelector('#adhd-yuki-ruler-color-hex');
    const resetRulerColorBtn = panel.querySelector('#adhd-yuki-reset-ruler-color');
    const rulerHeightInput = panel.querySelector('#adhd-yuki-ruler-height');
    const rulerHeightVal = panel.querySelector('#adhd-yuki-ruler-height-val');
    const rulerPosInput = panel.querySelector('#adhd-yuki-ruler-pos');
    const rulerPosVal = panel.querySelector('#adhd-yuki-ruler-pos-val');
    const bottomPadInput = panel.querySelector('#adhd-yuki-bottom-pad');

    const boldToggle = panel.querySelector('#adhd-yuki-bold-toggle');
    const boldRatioInput = panel.querySelector('#adhd-yuki-bold-ratio');
    const boldRatioVal = panel.querySelector('#adhd-yuki-bold-ratio-val');
    const boldRerollBtn = panel.querySelector('#adhd-yuki-bold-reroll');

    const spacingToggle = panel.querySelector('#adhd-yuki-spacing-toggle');
    const lineHeightInput = panel.querySelector('#adhd-yuki-line-height');
    const lineHeightVal = panel.querySelector('#adhd-yuki-line-height-val');
    const paraGapInput = panel.querySelector('#adhd-yuki-para-gap');
    const paraGapVal = panel.querySelector('#adhd-yuki-para-gap-val');
    const resetSpacingBtn = panel.querySelector('#adhd-yuki-reset-spacing');

    const fabSizeInput = panel.querySelector('#adhd-yuki-fab-size');
    const fabSizeVal = panel.querySelector('#adhd-yuki-fab-size-val');
    const fabOpacityInput = panel.querySelector('#adhd-yuki-fab-opacity');
    const fabOpacityVal = panel.querySelector('#adhd-yuki-fab-opacity-val');
    const iconInput = panel.querySelector('#adhd-yuki-icon-input');
    const previewBox = panel.querySelector('#adhd-yuki-preview-box');
    const previewImg = panel.querySelector('#adhd-yuki-preview-img');
    const previewFallback = panel.querySelector('#adhd-yuki-preview-fallback');
    const saveIconBtn = panel.querySelector('#adhd-yuki-save-icon');
    const resetIconBtn = panel.querySelector('#adhd-yuki-reset-icon');
    const statusEl = panel.querySelector('#adhd-yuki-status');

    const extMaster = extCard?.querySelector('#adhd-yuki-ext-master');
    const extFab = extCard?.querySelector('#adhd-yuki-ext-fab');
    const extFocus = extCard?.querySelector('#adhd-yuki-ext-focus');
    const extBold = extCard?.querySelector('#adhd-yuki-ext-bold');
    const extSpacing = extCard?.querySelector('#adhd-yuki-ext-spacing');
    const extResetPos = extCard?.querySelector('#adhd-yuki-ext-reset-pos');

    function setStatus(text, isError = false) {
        statusEl.textContent = text;
        statusEl.classList.toggle('is-error', isError);
    }

    function openPanel() {
        if (!isReadingActive()) return;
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

    // 6. 专注高亮逻辑（支持多段连续聚光）
    function getChatEl() {
        return document.getElementById('chat');
    }

    function getReadableParagraphs() {
        const chatEl = getChatEl();
        if (!chatEl) return [];
        return Array.from(chatEl.querySelectorAll('.mes_text p')).filter((p) => {
            const rect = p.getBoundingClientRect();
            return rect.height > 0 && p.textContent.trim().length > 0;
        });
    }

    function clearFocusedParagraphs() {
        for (const el of focusedParas) {
            el.classList.remove('adhd-yuki-focused');
        }
        focusedParas = [];
        document.querySelectorAll('#chat .mes_text p.adhd-yuki-focused').forEach((el) => {
            el.classList.remove('adhd-yuki-focused');
        });
    }

    function setFocusedWindow(paras, startIdx) {
        const count = clamp(Math.round(Number(settings.paraCount ?? 1)), 1, 5);
        const safeStart = clamp(startIdx, 0, Math.max(0, paras.length - 1));
        const nextList = paras.slice(safeStart, safeStart + count);

        const same = nextList.length === focusedParas.length && nextList.every((el, idx) => el === focusedParas[idx]);
        if (same) return;

        clearFocusedParagraphs();
        for (const el of nextList) {
            el.classList.add('adhd-yuki-focused');
        }
        focusedParas = nextList;
    }

    function pickParagraphsNearCenter() {
        const chatEl = getChatEl();
        if (!chatEl || !isReadingActive()) return;

        const paras = getReadableParagraphs();
        if (!paras.length) return;

        const chatRect = chatEl.getBoundingClientRect();
        if (chatRect.height <= 0) return;

        const count = clamp(Math.round(Number(settings.paraCount ?? 1)), 1, 5);
        const maxScroll = Math.max(0, chatEl.scrollHeight - chatEl.clientHeight);
        if (maxScroll > 0 && maxScroll - chatEl.scrollTop <= 10) {
            const startIdx = Math.max(0, paras.length - count);
            setFocusedWindow(paras, startIdx);
            return;
        }

        const targetY = chatRect.top + chatRect.height * 0.42;
        let bestIdx = 0;
        let bestDist = Infinity;

        for (let i = 0; i < paras.length; i += 1) {
            const rect = paras[i].getBoundingClientRect();
            if (rect.bottom < chatRect.top || rect.top > chatRect.bottom) continue;

            if (rect.top <= targetY && rect.bottom >= targetY) {
                bestIdx = i;
                bestDist = 0;
                break;
            }
            const center = rect.top + rect.height / 2;
            const dist = Math.abs(center - targetY);
            if (dist < bestDist) {
                bestDist = dist;
                bestIdx = i;
            }
        }

        setFocusedWindow(paras, bestIdx);
    }

    function updateRulerGeometry(instant = false) {
        const chatEl = getChatEl();
        if (!chatEl || !isReadingActive() || !settings.focusEnabled || settings.focusMode !== 'ruler') {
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

        const active = isReadingActive();
        const rulerActive = active && Boolean(settings.focusEnabled && settings.focusMode === 'ruler');
        const paraActive = active && Boolean(settings.focusEnabled && settings.focusMode === 'paragraph');

        document.body.classList.toggle('adhd-yuki-typing', isTyping);
        document.body.classList.toggle('adhd-yuki-bottom-pad-on', rulerActive && Boolean(settings.bottomPadEnabled));
        document.body.classList.toggle('adhd-yuki-para-focus', paraActive);

        if (rulerActive) {
            clearFocusedParagraphs();
            updateRulerGeometry(instant);
        } else {
            rulerOverlay.classList.remove('is-active');
            root.style.setProperty('--adhd-yuki-bottom-pad', '0px');
        }

        if (paraActive) {
            const hasValidFocus = focusedParas.length > 0 && focusedParas.every((el) => document.body.contains(el));
            if (!hasValidFocus) {
                pickParagraphsNearCenter();
            }
        } else {
            clearFocusedParagraphs();
        }
    }

    function syncFabVisibility() {
        const showFab = isReadingActive() && Boolean(settings.fabEnabled);
        fab.classList.toggle('is-hidden', !showFab);
        if (!showFab) {
            closePanel();
        } else {
            positionFab(fab, settings);
        }
    }

    function syncEnvironmentState(instant = true, forceBold = false) {
        isSuspended = isWelcomeScreen() || isAnyDrawerOpen();
        const active = isReadingActive();

        syncFabVisibility();
        applySpacing(settings, active);
        applyFocus(instant);
        applyBoldAll(settings, active, forceBold);
    }

    function scheduleEnvironmentCheck() {
        if (envRafId !== null) return;
        envRafId = requestAnimationFrame(() => {
            envRafId = null;
            syncEnvironmentState(true, false);
        });
    }

    function scheduleScrollUpdate() {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(() => {
            rafId = null;
            if (!isReadingActive() || !settings.focusEnabled) return;
            if (settings.focusMode === 'ruler') {
                updateRulerGeometry(false);
            } else if (settings.focusMode === 'paragraph' && settings.paraAutoFollow) {
                if (Date.now() >= manualTapUntil) {
                    pickParagraphsNearCenter();
                }
            }
        });
    }

    function bindChatListeners() {
        const chatEl = getChatEl();
        if (!chatEl || chatEl.dataset.adhdYukiBound === '1') return;
        chatEl.dataset.adhdYukiBound = '1';

        chatEl.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
        chatEl.addEventListener('click', (e) => {
            if (!isReadingActive() || !settings.focusEnabled || settings.focusMode !== 'paragraph') return;
            if (e.target.closest('a, button, input, textarea, select')) return;
            const para = e.target.closest('.mes_text p');
            if (!para || !chatEl.contains(para)) return;
            const paras = getReadableParagraphs();
            const idx = paras.indexOf(para);
            if (idx === -1) return;
            manualTapUntil = Date.now() + 400;
            setFocusedWindow(paras, idx);
        });
    }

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

    // 监听打字状态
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

    // 7. 双向同步所有 UI 控件
    function syncAllUI() {
        const colorHex = normalizeHexColor(settings.rulerColor);
        const paraCount = clamp(Math.round(Number(settings.paraCount ?? 1)), 1, 5);
        const boldRatio = clamp(Number(settings.boldRatio ?? DEFAULT_SETTINGS.boldRatio), 0.1, 0.5);
        const fabSize = getFabSize(settings);
        const fabOpacity = clamp(Number(settings.fabOpacity ?? DEFAULT_SETTINGS.fabOpacity), 0.15, 1);

        focusToggle.checked = Boolean(settings.focusEnabled);
        segBtns.forEach((btn) => {
            btn.classList.toggle('is-active', btn.dataset.mode === settings.focusMode);
        });
        dimOpacityInput.value = String(settings.dimOpacity);
        dimOpacityVal.textContent = `${Math.round(settings.dimOpacity * 100)}%`;

        paraCountInput.value = String(paraCount);
        paraCountVal.textContent = `${paraCount} 段`;
        paraFollowInput.checked = Boolean(settings.paraAutoFollow);

        rulerColorInput.value = colorHex;
        rulerColorHex.textContent = colorHex;
        rulerHeightInput.value = String(settings.rulerHeight);
        rulerHeightVal.textContent = `${Math.round(settings.rulerHeight)}px`;
        rulerPosInput.value = String(settings.rulerPosition);
        rulerPosVal.textContent = `${Math.round(settings.rulerPosition)}%`;
        bottomPadInput.checked = Boolean(settings.bottomPadEnabled);

        rulerControls.classList.toggle('adhd-yuki-hidden', settings.focusMode !== 'ruler');
        paraControls.classList.toggle('adhd-yuki-hidden', settings.focusMode !== 'paragraph');

        boldToggle.checked = Boolean(settings.boldEnabled);
        boldRatioInput.value = String(boldRatio);
        boldRatioVal.textContent = `${Math.round(boldRatio * 100)}%`;

        spacingToggle.checked = Boolean(settings.spacingEnabled);
        lineHeightInput.value = String(settings.lineHeight);
        lineHeightVal.textContent = Number(settings.lineHeight).toFixed(2);
        paraGapInput.value = String(settings.paraGap);
        paraGapVal.textContent = `${Number(settings.paraGap).toFixed(1)}em`;

        fabSizeInput.value = String(fabSize);
        fabSizeVal.textContent = `${fabSize}px`;
        fabOpacityInput.value = String(fabOpacity);
        fabOpacityVal.textContent = `${Math.round(fabOpacity * 100)}%`;

        if (extMaster) extMaster.checked = Boolean(settings.extensionEnabled);
        if (extFab) extFab.checked = Boolean(settings.fabEnabled);
        if (extFocus) extFocus.checked = Boolean(settings.focusEnabled);
        if (extBold) extBold.checked = Boolean(settings.boldEnabled);
        if (extSpacing) extSpacing.checked = Boolean(settings.spacingEnabled);
    }

    function refreshIcons(url) {
        applyImage(fab, fabImg, fabFallback, url);
        applyImage(previewBox, previewImg, previewFallback, url);
    }

    bindChatListeners();
    observeEnvironment();
    syncAllUI();
    iconInput.value = settings.iconUrl || DEFAULT_ICON_URL;
    refreshIcons(settings.iconUrl || DEFAULT_ICON_URL);
    positionFab(fab, settings);
    syncEnvironmentState(true, false);

    // 8. 扩展页独立条目交互
    extMaster?.addEventListener('change', () => {
        settings.extensionEnabled = extMaster.checked;
        syncEnvironmentState(true, false);
        saveSettings();
    });

    extFab?.addEventListener('change', () => {
        settings.fabEnabled = extFab.checked;
        syncFabVisibility();
        saveSettings();
    });

    extFocus?.addEventListener('change', () => {
        settings.focusEnabled = extFocus.checked;
        syncAllUI();
        applyFocus(true);
        saveSettings();
    });

    extBold?.addEventListener('change', () => {
        settings.boldEnabled = extBold.checked;
        syncAllUI();
        applyBoldAll(settings, isReadingActive(), false);
        saveSettings();
    });

    extSpacing?.addEventListener('change', () => {
        settings.spacingEnabled = extSpacing.checked;
        syncAllUI();
        applySpacing(settings, isReadingActive());
        saveSettings();
    });

    extResetPos?.addEventListener('click', () => {
        settings.fabSide = DEFAULT_SETTINGS.fabSide;
        settings.fabYRatio = DEFAULT_SETTINGS.fabYRatio;
        settings.fabEnabled = true;
        positionFab(fab, settings);
        syncAllUI();
        syncFabVisibility();
        saveSettings();
    });

    // 9. 面板开关
    backdrop.addEventListener('click', closePanel);
    closeBtn.addEventListener('click', closePanel);

    // 10. 专注高亮交互
    function enableFocusIfOff() {
        if (!settings.focusEnabled) {
            settings.focusEnabled = true;
            syncAllUI();
        }
    }

    focusToggle.addEventListener('change', () => {
        settings.focusEnabled = focusToggle.checked;
        syncAllUI();
        applyFocus(true);
        saveSettings();
    });

    segBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            settings.focusMode = btn.dataset.mode === 'ruler' ? 'ruler' : 'paragraph';
            syncAllUI();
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

    paraCountInput.addEventListener('input', () => {
        settings.paraCount = Number(paraCountInput.value);
        enableFocusIfOff();
        paraCountVal.textContent = `${settings.paraCount} 段`;
        if (settings.focusMode === 'paragraph') {
            if (focusedParas.length > 0) {
                const paras = getReadableParagraphs();
                const startIdx = paras.indexOf(focusedParas[0]);
                if (startIdx !== -1) {
                    setFocusedWindow(paras, startIdx);
                } else {
                    pickParagraphsNearCenter();
                }
            } else {
                pickParagraphsNearCenter();
            }
        }
        saveSettings();
    });

    paraFollowInput.addEventListener('change', () => {
        settings.paraAutoFollow = paraFollowInput.checked;
        if (settings.paraAutoFollow) {
            pickParagraphsNearCenter();
        }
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

    // 11. 中文随机加粗交互
    boldToggle.addEventListener('change', () => {
        settings.boldEnabled = boldToggle.checked;
        syncAllUI();
        applyBoldAll(settings, isReadingActive(), false);
        saveSettings();
    });

    boldRatioInput.addEventListener('input', () => {
        settings.boldRatio = Number(boldRatioInput.value);
        if (!settings.boldEnabled) {
            settings.boldEnabled = true;
            syncAllUI();
        } else {
            boldRatioVal.textContent = `${Math.round(settings.boldRatio * 100)}%`;
        }
        applyBoldAll(settings, isReadingActive(), true);
        saveSettings();
    });

    boldRerollBtn.addEventListener('click', () => {
        settings.boldSeed = (Number(settings.boldSeed) || 1) + 1;
        if (!settings.boldEnabled) {
            settings.boldEnabled = true;
            syncAllUI();
        }
        applyBoldAll(settings, isReadingActive(), true);
        saveSettings();
    });

    // 12. 排版间距交互
    spacingToggle.addEventListener('change', () => {
        settings.spacingEnabled = spacingToggle.checked;
        syncAllUI();
        applySpacing(settings, isReadingActive());
        saveSettings();
    });

    lineHeightInput.addEventListener('input', () => {
        settings.lineHeight = Number(lineHeightInput.value);
        if (!settings.spacingEnabled) {
            settings.spacingEnabled = true;
            syncAllUI();
        } else {
            lineHeightVal.textContent = settings.lineHeight.toFixed(2);
        }
        applySpacing(settings, isReadingActive());
        saveSettings();
    });

    paraGapInput.addEventListener('input', () => {
        settings.paraGap = Number(paraGapInput.value);
        if (!settings.spacingEnabled) {
            settings.spacingEnabled = true;
            syncAllUI();
        } else {
            paraGapVal.textContent = `${settings.paraGap.toFixed(1)}em`;
        }
        applySpacing(settings, isReadingActive());
        saveSettings();
    });

    resetSpacingBtn.addEventListener('click', () => {
        settings.lineHeight = DEFAULT_SETTINGS.lineHeight;
        settings.paraGap = DEFAULT_SETTINGS.paraGap;
        syncAllUI();
        applySpacing(settings, isReadingActive());
        saveSettings();
    });

    // 13. 悬浮图标大小、透明度与自定义链接
    fabSizeInput.addEventListener('input', () => {
        settings.fabSize = Number(fabSizeInput.value);
        fabSizeVal.textContent = `${settings.fabSize}px`;
        applyFabStyle(settings);
        positionFab(fab, settings);
        saveSettings();
    });

    fabOpacityInput.addEventListener('input', () => {
        settings.fabOpacity = Number(fabOpacityInput.value);
        fabOpacityVal.textContent = `${Math.round(settings.fabOpacity * 100)}%`;
        applyFabStyle(settings);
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

    // 14. 悬浮图标拖动与贴边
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

        const size = getFabSize(settings);
        const maxLeft = Math.max(EDGE_MARGIN, window.innerWidth - size - EDGE_MARGIN);
        const maxTop = Math.max(EDGE_MARGIN, window.innerHeight - size - EDGE_MARGIN);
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

    // 15. 视口变化与酒馆事件同步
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
        bindChatListeners();
        scheduleEnvironmentCheck();
    };

    const refreshEditedBold = () => {
        bindChatListeners();
        requestAnimationFrame(() => syncEnvironmentState(true, true));
    };

    eventSource.on(event_types.CHAT_CHANGED, refreshAfterRender);
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, refreshAfterRender);
    eventSource.on(event_types.USER_MESSAGE_RENDERED, refreshAfterRender);
    eventSource.on(event_types.MESSAGE_SWIPED, refreshEditedBold);
    eventSource.on(event_types.MESSAGE_EDITED, refreshEditedBold);
    eventSource.on(event_types.GENERATION_ENDED, refreshAfterRender);
}

const { eventSource, event_types } = SillyTavern.getContext();
eventSource.on(event_types.APP_READY, initExtension);
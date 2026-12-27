const MODULE_NAME = 'adhd_reader_yuki';
const OLD_DEFAULT_ICON_URL = 'https://pub-48dc71658f41402c99bcd8033a8a0b60.r2.dev/a51809f2clccf6be3ed8afdbc8009f8a.png';
const DEFAULT_ICON_URL = 'https://pub-48dc71658f41402c99bcd8033a8a0b60.r2.dev/%E6%9C%AA%E6%A0%87%E9%A2%98-1.png';
const EDGE_MARGIN = 8;

const HAN_CHAR_RE = /[\u4e00-\u9fff]/;
const BOLD_SKIP_TAGS = new Set([
    'CODE', 'PRE', 'SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT',
    'SELECT', 'BUTTON', 'STRONG', 'B', 'A', 'SVG', 'MATH',
]);

const DAY_THEMES = [
    { id: 'mono', label: '素白', bg: '#fafafa', accent: '#2d2d2d' },
    { id: 'vanilla', label: '奶咖', bg: '#f7f1e3', accent: '#691714' },
    { id: 'iceblue', label: '雾蓝', bg: '#f2f7fa', accent: '#b2d5e5' },
    { id: 'graypink', label: '格雷', bg: '#f6f6f6', accent: '#fc7ea8' },
];

const VALID_DAY_THEMES = new Set(DAY_THEMES.map((t) => t.id));

const PREVIEW_PARAS = [
    ['100%', '74%'],
    ['86%'],
    ['98%', '92%', '100%', '64%'],
    ['92%', '70%'],
    ['78%'],
    ['96%', '62%'],
];

const DEFAULT_SETTINGS = Object.freeze({
    theme: 'mono',
    autoNight: true,
    forceNight: false,

    fabEnabled: true,
    fabSize: 40,
    iconUrl: DEFAULT_ICON_URL,
    fabOpacity: 0.85,
    fabSide: 'right',
    fabYRatio: 0.65,

    focusEnabled: false,
    paraCount: 1,
    paraPosition: 45,
    paraFeather: true,
    paraLongLine: true,
    paraAutoFollow: true,
    dimOpacity: 0.75,

    scrollTopOnGen: true,

    boldEnabled: false,
    boldRatio: 0.25,
    boldSeed: 1,

    spacingEnabled: false,
    lineHeight: 1.85,
    paraGap: 1.0,
});

function getSettings() {
    const { extensionSettings } = SillyTavern.getContext();
    if (!extensionSettings[MODULE_NAME]) {
        extensionSettings[MODULE_NAME] = { ...DEFAULT_SETTINGS };
    }
    const s = extensionSettings[MODULE_NAME];
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (!Object.hasOwn(s, key)) {
            s[key] = DEFAULT_SETTINGS[key];
        }
    }
    if (!VALID_DAY_THEMES.has(s.theme)) {
        s.theme = DEFAULT_SETTINGS.theme;
    }
    if (s.iconUrl === OLD_DEFAULT_ICON_URL) {
        s.iconUrl = DEFAULT_ICON_URL;
        saveSettings();
    }
    return s;
}

function saveSettings() {
    const { saveSettingsDebounced } = SillyTavern.getContext();
    saveSettingsDebounced();
}

function isValidIconUrl(url) {
    return /^https?:\/\//i.test(url) || /^data:image\//i.test(url);
}

function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
}

function compressImageToDataUrl(file, maxSize = 160) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type.startsWith('image/')) {
            reject(new Error('请选择图片文件'));
            return;
        }
        const objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            try {
                const { naturalWidth: w, naturalHeight: h } = img;
                if (!w || !h) {
                    throw new Error('图片尺寸无效');
                }
                const scale = Math.min(1, maxSize / Math.max(w, h));
                const targetW = Math.max(1, Math.round(w * scale));
                const targetH = Math.max(1, Math.round(h * scale));

                const canvas = document.createElement('canvas');
                canvas.width = targetW;
                canvas.height = targetH;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    throw new Error('当前浏览器不支持图片处理');
                }
                ctx.clearRect(0, 0, targetW, targetH);
                ctx.drawImage(img, 0, 0, targetW, targetH);

                let dataUrl = canvas.toDataURL('image/png');
                if (dataUrl.length > 120000) {
                    const webpUrl = canvas.toDataURL('image/webp', 0.85);
                    if (webpUrl.startsWith('data:image/webp') && webpUrl.length < dataUrl.length) {
                        dataUrl = webpUrl;
                    }
                }
                resolve(dataUrl);
            } catch (err) {
                reject(err);
            } finally {
                URL.revokeObjectURL(objectUrl);
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('图片读取失败，请换一张试试'));
        };
        img.src = objectUrl;
    });
}

function computeFocusedWindow(total, anchorIdx, count) {
    if (total <= 0) return { start: 0, end: -1 };
    const safeCount = clamp(Math.round(Number(count) || 1), 1, 3);
    const maxIdx = total - 1;
    const safeAnchor = clamp(anchorIdx, 0, maxIdx);

    const before = Math.floor(safeCount / 2);
    let start = safeAnchor - before;
    let end = start + safeCount - 1;
    if (start < 0) {
        start = 0;
        end = Math.min(maxIdx, safeCount - 1);
    }
    if (end > maxIdx) {
        end = maxIdx;
        start = Math.max(0, end - safeCount + 1);
    }
    return { start, end };
}

function getParagraphLineHeight(el) {
    const style = window.getComputedStyle(el);
    const lh = parseFloat(style.lineHeight);
    if (Number.isFinite(lh) && lh > 0) return lh;
    const fs = parseFloat(style.fontSize);
    return (Number.isFinite(fs) && fs > 0 ? fs : 16) * 1.65;
}

function alphaAt(y, fadeStart, coreStart, coreEnd, fadeEnd, coreAlpha, outsideAlpha) {
    if (y <= fadeStart || y >= fadeEnd) return outsideAlpha;
    if (y >= coreStart && y <= coreEnd) return coreAlpha;
    if (y < coreStart) {
        const t = (y - fadeStart) / Math.max(1, coreStart - fadeStart);
        return outsideAlpha + (coreAlpha - outsideAlpha) * clamp(t, 0, 1);
    }
    const t = (fadeEnd - y) / Math.max(1, fadeEnd - coreEnd);
    return outsideAlpha + (coreAlpha - outsideAlpha) * clamp(t, 0, 1);
}

function buildLineMaskGradient(height, localY, halfCore, fadePx, coreAlpha, outsideAlpha) {
    const coreStart = localY - halfCore;
    const coreEnd = localY + halfCore;
    const fadeStart = coreStart - fadePx;
    const fadeEnd = coreEnd + fadePx;

    const stops = [];
    const addStop = (yPx, alpha) => {
        stops.push(`rgba(0, 0, 0, ${clamp(alpha, 0, 1).toFixed(3)}) ${yPx.toFixed(1)}px`);
    };

    addStop(0, alphaAt(0, fadeStart, coreStart, coreEnd, fadeEnd, coreAlpha, outsideAlpha));
    if (fadeStart > 0 && fadeStart < height) addStop(fadeStart, outsideAlpha);
    if (coreStart > 0 && coreStart < height) addStop(coreStart, coreAlpha);
    if (coreEnd > 0 && coreEnd < height) addStop(coreEnd, coreAlpha);
    if (fadeEnd > 0 && fadeEnd < height) addStop(fadeEnd, outsideAlpha);
    addStop(height, alphaAt(height, fadeStart, coreStart, coreEnd, fadeEnd, coreAlpha, outsideAlpha));

    return `linear-gradient(to bottom, ${stops.join(', ')})`;
}

function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function createRng(seed) {
    let t = seed >>> 0;
    return () => {
        t = (t + 0x6d2b79f5) >>> 0;
        let r = Math.imul(t ^ (t >>> 15), 1 | t);
        r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
        return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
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

function getFabSize(settings) {
    return clamp(Math.round(Number(settings.fabSize ?? DEFAULT_SETTINGS.fabSize)), 28, 60);
}

function applyFabAppearance(settings) {
    const opacity = clamp(Number(settings.fabOpacity ?? DEFAULT_SETTINGS.fabOpacity), 0.15, 1);
    const size = getFabSize(settings);
    document.documentElement.style.setProperty('--adhd-yuki-fab-opacity', String(opacity));
    document.documentElement.style.setProperty('--adhd-yuki-fab-size', `${size}px`);
}

function applySpacing(settings, suspended = false) {
    const root = document.documentElement;
    root.style.setProperty('--adhd-yuki-line-height', String(settings.lineHeight));
    root.style.setProperty('--adhd-yuki-para-gap', `${settings.paraGap}em`);
    document.body.classList.toggle('adhd-yuki-spacing-on', !suspended && Boolean(settings.spacingEnabled));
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

function unwrapBoldInElement(rootEl) {
    const spans = rootEl.querySelectorAll('span.adhd-yuki-bold');
    if (!spans.length) return false;
    spans.forEach((span) => {
        const parent = span.parentNode;
        if (!parent) return;
        while (span.firstChild) {
            parent.insertBefore(span.firstChild, span);
        }
        parent.removeChild(span);
    });
    rootEl.normalize();
    return true;
}

function unwrapAllBold() {
    const chatEl = document.getElementById('chat');
    if (!chatEl) return;
    chatEl.querySelectorAll('.mes_text').forEach((mesText) => {
        unwrapBoldInElement(mesText);
        delete mesText.dataset.adhdYukiBoldSig;
    });
}

function shouldSkipTextNode(node, rootEl) {
    let cur = node.parentElement;
    while (cur && cur !== rootEl) {
        if (BOLD_SKIP_TAGS.has(cur.tagName)) return true;
        if (cur.classList && cur.classList.contains('adhd-yuki-bold')) return true;
        cur = cur.parentElement;
    }
    return false;
}

function applyBoldToMesText(mesText, settings, force = false) {
    if (!mesText) return;
    const ratio = clamp(Number(settings.boldRatio ?? DEFAULT_SETTINGS.boldRatio), 0.1, 0.5);
    const seed = Number(settings.boldSeed ?? DEFAULT_SETTINGS.boldSeed);
    const sig = `${ratio}|${seed}`;

    if (!force && mesText.dataset.adhdYukiBoldSig === sig) return;

    unwrapBoldInElement(mesText);

    const mesEl = mesText.closest('.mes');
    const mesKey = mesEl?.getAttribute('mesid') || '';

    const walker = document.createTreeWalker(mesText, NodeFilter.SHOW_TEXT, null);
    const textNodes = [];
    let current;
    while ((current = walker.nextNode())) {
        if (!current.nodeValue || !HAN_CHAR_RE.test(current.nodeValue)) continue;
        if (shouldSkipTextNode(current, mesText)) continue;
        textNodes.push(current);
    }

    textNodes.forEach((node, idx) => {
        const text = node.nodeValue;
        const rng = createRng(hashString(`${mesKey}|${seed}|${idx}`));
        const frag = document.createDocumentFragment();
        let buffer = '';
        let inBold = false;
        let boldRun = 0;

        const flush = () => {
            if (!buffer) return;
            if (inBold) {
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
            const isHan = HAN_CHAR_RE.test(ch);
            let wantBold = false;

            if (isHan) {
                if (boldRun < 2) {
                    wantBold = rng() < ratio;
                }
                boldRun = wantBold ? boldRun + 1 : 0;
            } else {
                boldRun = 0;
            }

            if (wantBold !== inBold) {
                flush();
                inBold = wantBold;
            }
            buffer += ch;
        }
        flush();

        if (node.parentNode) {
            node.parentNode.replaceChild(frag, node);
        }
    });

    mesText.dataset.adhdYukiBoldSig = sig;
}

function applyBoldAll(settings, suspended = false, force = false) {
    document.body.classList.toggle('adhd-yuki-bold-on', !suspended && Boolean(settings.boldEnabled));
    if (!settings.boldEnabled) {
        unwrapAllBold();
        return;
    }
    if (suspended) return;

    const chatEl = document.getElementById('chat');
    if (!chatEl) return;
    chatEl.querySelectorAll('.mes_text').forEach((mesText) => {
        applyBoldToMesText(mesText, settings, force);
    });
}

function buildThemeButtonsMarkup() {
    return DAY_THEMES.map((t) => `
        <button type="button" class="adhd-yuki-theme-btn" data-role="theme-btn" data-theme="${t.id}">
            <span class="adhd-yuki-theme-swatch">
                <span style="background:${t.bg};"></span>
                <span style="background:${t.accent};"></span>
            </span>
            <span>${t.label}</span>
        </button>
    `).join('');
}

function buildPhoneParasMarkup() {
    return PREVIEW_PARAS.map((lines) => {
        const lineHtml = lines
            .map((w) => `<span class="adhd-yuki-phone-line" style="width:${w};"></span>`)
            .join('');
        return `<div class="adhd-yuki-phone-para" data-role="phone-para">${lineHtml}</div>`;
    }).join('');
}

function buildControlsMarkup(scope) {
    return `
        <div class="adhd-yuki-section">
            <div class="adhd-yuki-section-head">
                <span class="adhd-yuki-section-title">整段聚光</span>
                <label class="adhd-yuki-switch" aria-label="启用整段聚光">
                    <input type="checkbox" data-role="focus-toggle" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <span class="adhd-yuki-label">压暗深度</span>
                    <span class="adhd-yuki-value" data-role="dim-opacity-val"></span>
                </div>
                <input class="adhd-yuki-range" data-role="dim-opacity" type="range" min="0.15" max="0.85" step="0.05" />
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <span class="adhd-yuki-label">聚光段数</span>
                    <span class="adhd-yuki-value" data-role="para-count-val"></span>
                </div>
                <div class="adhd-yuki-segmented">
                    <button type="button" class="adhd-yuki-seg-btn" data-role="para-count-btn" data-count="1">1 段</button>
                    <button type="button" class="adhd-yuki-seg-btn" data-role="para-count-btn" data-count="2">2 段</button>
                    <button type="button" class="adhd-yuki-seg-btn" data-role="para-count-btn" data-count="3">3 段</button>
                </div>
            </div>

            <div class="adhd-yuki-pos-row">
                <div class="adhd-yuki-phone-screen" data-role="phone-screen" aria-label="拖动调整聚光位置">
                    <span class="adhd-yuki-phone-notch"></span>
                    ${buildPhoneParasMarkup()}
                    <span class="adhd-yuki-phone-marker" data-role="phone-marker"></span>
                </div>
                <div class="adhd-yuki-pos-info">
                    <div>
                        <div class="adhd-yuki-pos-head">
                            <span class="adhd-yuki-label">聚光位置</span>
                            <span class="adhd-yuki-value" data-role="para-pos-val"></span>
                        </div>
                        <div class="adhd-yuki-pos-desc">
                            在左侧手机框内上下拖动或轻点，调整你平时习惯盯着的阅读高度。
                        </div>
                    </div>
                    <button type="button" class="adhd-yuki-pos-reset" data-role="reset-para-pos">居中 45%</button>
                </div>
            </div>

            <div class="adhd-yuki-toggle-row">
                <span class="adhd-yuki-label">长段按行柔光</span>
                <label class="adhd-yuki-switch">
                    <input type="checkbox" data-role="para-long-line" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>

            <div class="adhd-yuki-toggle-row">
                <span class="adhd-yuki-label">柔光渐变（前后轻提亮）</span>
                <label class="adhd-yuki-switch">
                    <input type="checkbox" data-role="para-feather" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>

            <div class="adhd-yuki-toggle-row">
                <span class="adhd-yuki-label">随滑动自动切换</span>
                <label class="adhd-yuki-switch">
                    <input type="checkbox" data-role="para-follow" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>
            <div class="adhd-yuki-hint">轻点任意段落或长段中的某一行，即可移到该处；接近底部时会自动平滑滑向最后一段。</div>
        </div>

        <div class="adhd-yuki-section">
            <div class="adhd-yuki-section-head is-solo">
                <span class="adhd-yuki-section-title">新回复跳回最新楼顶部</span>
                <label class="adhd-yuki-switch" aria-label="生成新回复后跳回最新楼顶部">
                    <input type="checkbox" data-role="scroll-top-toggle" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>
        </div>

        <div class="adhd-yuki-section">
            <div class="adhd-yuki-section-head">
                <span class="adhd-yuki-section-title">中文随机加粗</span>
                <label class="adhd-yuki-switch" aria-label="启用中文随机加粗">
                    <input type="checkbox" data-role="bold-toggle" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <span class="adhd-yuki-label">加粗比例</span>
                    <span class="adhd-yuki-value" data-role="bold-ratio-val"></span>
                </div>
                <input class="adhd-yuki-range" data-role="bold-ratio" type="range" min="0.1" max="0.5" step="0.05" />
            </div>

            <button type="button" class="adhd-yuki-btn is-full" data-role="bold-reroll">换一批加粗位置</button>
        </div>

        <div class="adhd-yuki-section">
            <div class="adhd-yuki-section-head">
                <span class="adhd-yuki-section-title">排版间距</span>
                <label class="adhd-yuki-switch" aria-label="启用排版间距">
                    <input type="checkbox" data-role="spacing-toggle" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <span class="adhd-yuki-label">行间距</span>
                    <span class="adhd-yuki-value" data-role="line-height-val"></span>
                </div>
                <input class="adhd-yuki-range" data-role="line-height" type="range" min="1.2" max="2.8" step="0.05" />
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <span class="adhd-yuki-label">段间距</span>
                    <span class="adhd-yuki-value" data-role="para-gap-val"></span>
                </div>
                <input class="adhd-yuki-range" data-role="para-gap" type="range" min="0" max="4.0" step="0.1" />
            </div>

            <button type="button" class="adhd-yuki-btn is-full" data-role="reset-spacing">恢复默认间距</button>
        </div>

        <div class="adhd-yuki-section">
            <div class="adhd-yuki-section-head">
                <span class="adhd-yuki-section-title">面板配色</span>
                <span class="adhd-yuki-value" data-role="theme-state-val"></span>
            </div>

            <div class="adhd-yuki-theme-grid">
                ${buildThemeButtonsMarkup()}
            </div>

            <div class="adhd-yuki-toggle-row">
                <span class="adhd-yuki-label">跟随手机夜间模式</span>
                <label class="adhd-yuki-switch">
                    <input type="checkbox" data-role="auto-night-toggle" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>

            <div class="adhd-yuki-toggle-row">
                <span class="adhd-yuki-label">手动夜间配色</span>
                <label class="adhd-yuki-switch">
                    <input type="checkbox" data-role="force-night-toggle" />
                    <span class="adhd-yuki-switch-track"></span>
                </label>
            </div>
        </div>

        <div class="adhd-yuki-section adhd-yuki-section-last">
            <div class="adhd-yuki-section-head">
                <span class="adhd-yuki-section-title">悬浮图标</span>
                ${scope === 'ext' ? `
                    <label class="adhd-yuki-switch" aria-label="启用悬浮图标">
                        <input type="checkbox" data-role="fab-toggle" />
                        <span class="adhd-yuki-switch-track"></span>
                    </label>
                ` : ''}
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <span class="adhd-yuki-label">图标大小</span>
                    <span class="adhd-yuki-value" data-role="fab-size-val"></span>
                </div>
                <input class="adhd-yuki-range" data-role="fab-size" type="range" min="28" max="60" step="2" />
            </div>

            <div class="adhd-yuki-control">
                <div class="adhd-yuki-control-meta">
                    <span class="adhd-yuki-label">图标透明度</span>
                    <span class="adhd-yuki-value" data-role="fab-opacity-val"></span>
                </div>
                <input class="adhd-yuki-range" data-role="fab-opacity" type="range" min="0.15" max="1" step="0.05" />
            </div>

            <input data-role="icon-file" type="file" accept="image/*" style="display:none;" />
            <button type="button" class="adhd-yuki-btn is-full is-primary is-upload" data-role="upload-icon">从本地 / 相册上传图标</button>

            <div class="adhd-yuki-icon-row">
                <div class="adhd-yuki-preview" data-role="preview-box">
                    <img data-role="preview-img" alt="图标预览" />
                    <span class="adhd-yuki-preview-fallback" data-role="preview-fallback">A</span>
                </div>
                <input class="adhd-yuki-input" data-role="icon-input" type="url" placeholder="或粘贴 https://... 图片链接" autocomplete="off" />
            </div>
            <div class="adhd-yuki-btn-row">
                <button type="button" class="adhd-yuki-btn" data-role="save-icon">保存链接</button>
                <button type="button" class="adhd-yuki-btn" data-role="reset-icon">恢复默认</button>
            </div>
            <div class="adhd-yuki-status" data-role="status"></div>
        </div>
    `;
}

function initExtension() {
    if (document.getElementById('adhd-yuki-fab')) return;

    const settings = getSettings();
    applyFabAppearance(settings);

    const darkMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

    let isSuspended = false;
    let focusedParas = [];
    let nearParas = [];
    let lastAnchorPara = null;
    let manualTapUntil = 0;
    let manualTargetY = null;
    let rafId = null;
    let envRafId = null;
    let scrollTopTimer = null;

    const paraAnimStates = new Map();
    let maskAnimRafId = null;
    let maskAnimLastTime = 0;
    let currentViewportY = null;
    let targetViewportY = null;

    const controlRoots = [];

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
        ${buildControlsMarkup('panel')}
    `;

    document.body.append(fab, backdrop, panel);
    controlRoots.push(panel);

    function getEffectiveTheme() {
        const systemDark = Boolean(darkMedia && darkMedia.matches);
        if (settings.forceNight || (settings.autoNight && systemDark)) {
            return 'night';
        }
        return VALID_DAY_THEMES.has(settings.theme) ? settings.theme : 'mono';
    }

    function applyTheme() {
        const effective = getEffectiveTheme();
        fab.setAttribute('data-adhd-theme', effective);
        backdrop.setAttribute('data-adhd-theme', effective);
        panel.setAttribute('data-adhd-theme', effective);
        const extRoot = document.getElementById('adhd-yuki-ext-settings');
        if (extRoot) {
            extRoot.setAttribute('data-adhd-theme', effective);
        }
    }

    function mountExtensionDrawer() {
        if (document.getElementById('adhd-yuki-ext-settings')) return;
        const container = document.getElementById('extensions_settings') || document.getElementById('extensions_settings2');
        if (!container) return;

        const wrapper = document.createElement('div');
        wrapper.id = 'adhd-yuki-ext-settings';
        wrapper.innerHTML = `
            <div class="inline-drawer">
                <div class="inline-drawer-toggle inline-drawer-header">
                    <b>ADHD-reader by yuki</b>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                </div>
                <div class="inline-drawer-content">
                    <div class="adhd-yuki-ext-body">
                        ${buildControlsMarkup('ext')}
                    </div>
                </div>
            </div>
        `;
        container.appendChild(wrapper);
        controlRoots.push(wrapper);
        bindControlRoot(wrapper);
        applyTheme();
    }

    function openPanel() {
        if (isSuspended || !settings.fabEnabled) return;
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
    panel.querySelector('.adhd-yuki-close').addEventListener('click', closePanel);

    function getChatEl() {
        return document.getElementById('chat');
    }

    function releaseMaskManaged(el) {
        el.style.transition = 'none';
        el.classList.remove('adhd-yuki-mask-managed');
        el.style.maskImage = '';
        el.style.webkitMaskImage = '';
        void el.offsetWidth;
        el.style.transition = '';
    }

    function resetAllParagraphMasksImmediate() {
        if (maskAnimRafId !== null) {
            cancelAnimationFrame(maskAnimRafId);
            maskAnimRafId = null;
        }
        maskAnimLastTime = 0;
        currentViewportY = null;
        targetViewportY = null;
        paraAnimStates.forEach((_state, el) => {
            if (document.body.contains(el)) {
                releaseMaskManaged(el);
            }
        });
        paraAnimStates.clear();
        document.querySelectorAll('#chat .mes_text p.adhd-yuki-mask-managed').forEach((el) => {
            releaseMaskManaged(el);
        });
    }

    function clearFocusedParagraphs() {
        resetAllParagraphMasksImmediate();
        focusedParas.forEach((el) => el.classList.remove('adhd-yuki-focused'));
        nearParas.forEach((el) => el.classList.remove('adhd-yuki-near'));
        focusedParas = [];
        nearParas = [];
        document.querySelectorAll('#chat .mes_text p.adhd-yuki-focused, #chat .mes_text p.adhd-yuki-near').forEach((el) => {
            el.classList.remove('adhd-yuki-focused', 'adhd-yuki-near');
        });
    }

    function getAllChatParagraphs() {
        const chatEl = getChatEl();
        if (!chatEl) return [];
        return Array.from(chatEl.querySelectorAll('.mes_text p')).filter((p) => {
            return p.getBoundingClientRect().height > 0;
        });
    }

    function getParaDimValues() {
        const dimOpacity = clamp(Number(settings.dimOpacity) || 0.75, 0.15, 0.85);
        const paraDim = clamp(1 - dimOpacity, 0.12, 0.85);
        const paraNear = clamp(paraDim + (1 - paraDim) * 0.2, paraDim, 0.9);
        return { dimOpacity, paraDim, paraNear };
    }

    function getEffectiveTargetY(chatEl, chatRect) {
        if (manualTargetY !== null && Date.now() < manualTapUntil) {
            return manualTargetY;
        }

        const baseRatio = clamp(Number(settings.paraPosition ?? DEFAULT_SETTINGS.paraPosition), 15, 85) / 100;
        const maxScroll = Math.max(0, chatEl.scrollHeight - chatEl.clientHeight);
        let posRatio = baseRatio;

        if (maxScroll > 0) {
            const distToBottom = Math.max(0, maxScroll - chatEl.scrollTop);
            const glideZone = Math.min(maxScroll, Math.max(120, chatRect.height * 0.42));
            if (distToBottom < glideZone) {
                const t = clamp(1 - distToBottom / glideZone, 0, 1);
                const eased = t * t * (3 - 2 * t);
                const bottomRatio = 0.92;
                posRatio = baseRatio + (bottomRatio - baseRatio) * eased;
            }
        }

        return chatRect.top + chatRect.height * posRatio;
    }

    function renderMaskState(el, state, rect, localY) {
        const grad = buildLineMaskGradient(
            rect.height,
            localY,
            state.halfCore,
            state.fadePx,
            state.coreAlpha,
            state.outsideAlpha,
        );
        el.style.webkitMaskImage = grad;
        el.style.maskImage = grad;
    }

    function ensureMaskAnimRunning() {
        if (maskAnimRafId !== null) return;
        maskAnimLastTime = 0;
        maskAnimRafId = requestAnimationFrame(stepMaskAnimations);
    }

    function stepMaskAnimations(now) {
        maskAnimRafId = null;
        if (isSuspended || !settings.focusEnabled) {
            resetAllParagraphMasksImmediate();
            return;
        }

        const dt = maskAnimLastTime ? Math.min(0.064, Math.max(0.004, (now - maskAnimLastTime) / 1000)) : 0.016;
        maskAnimLastTime = now;

        const fAlpha = 1 - Math.exp(-4.2 * dt);
        const fY = 1 - Math.exp(-12 * dt);

        let yDone = true;
        if (currentViewportY !== null && targetViewportY !== null) {
            currentViewportY += (targetViewportY - currentViewportY) * fY;
            yDone = Math.abs(targetViewportY - currentViewportY) < 0.6;
            if (yDone) {
                currentViewportY = targetViewportY;
            }
        }

        let needsMoreFrames = !yDone;

        for (const [el, state] of Array.from(paraAnimStates.entries())) {
            if (!document.body.contains(el)) {
                paraAnimStates.delete(el);
                continue;
            }

            const rect = el.getBoundingClientRect();
            if (rect.height <= 0) {
                releaseMaskManaged(el);
                paraAnimStates.delete(el);
                continue;
            }

            state.coreAlpha += (state.targetCore - state.coreAlpha) * fAlpha;
            state.outsideAlpha += (state.targetOutside - state.outsideAlpha) * fAlpha;

            const alphaDone =
                Math.abs(state.targetCore - state.coreAlpha) < 0.006 &&
                Math.abs(state.targetOutside - state.outsideAlpha) < 0.006;

            if (alphaDone) {
                state.coreAlpha = state.targetCore;
                state.outsideAlpha = state.targetOutside;
            }

            if (!state.isFocused && alphaDone) {
                releaseMaskManaged(el);
                paraAnimStates.delete(el);
                continue;
            }

            let localY;
            if (state.isFocused && currentViewportY !== null) {
                localY = currentViewportY - rect.top;
                state.frozenLocalY = localY;
            } else {
                localY = state.frozenLocalY;
            }

            renderMaskState(el, state, rect, localY);
            if (!alphaDone) {
                needsMoreFrames = true;
            }
        }

        if (needsMoreFrames) {
            maskAnimRafId = requestAnimationFrame(stepMaskAnimations);
        } else {
            maskAnimLastTime = 0;
            if (paraAnimStates.size === 0) {
                currentViewportY = null;
                targetViewportY = null;
            }
        }
    }

    function syncLongParagraphMaskTargets(overrideTargetY = null) {
        if (isSuspended || !settings.focusEnabled) {
            resetAllParagraphMasksImmediate();
            return;
        }

        const chatEl = getChatEl();
        if (!chatEl) return;
        const chatRect = chatEl.getBoundingClientRect();
        if (chatRect.height <= 0) return;

        const { paraDim, paraNear } = getParaDimValues();
        const nextTargetY = overrideTargetY !== null ? overrideTargetY : getEffectiveTargetY(chatEl, chatRect);

        const focusedSet = new Set(focusedParas);
        const nearSet = new Set(nearParas);
        const activeMaskedSet = new Set();

        const safeCount = clamp(Math.round(Number(settings.paraCount) || 1), 1, 3);
        let shouldMaskGroup = false;
        let avgLineH = 26;

        if (settings.paraLongLine && focusedParas.length > 0) {
            let sumLineH = 0;
            let totalH = 0;
            for (const p of focusedParas) {
                const rect = p.getBoundingClientRect();
                const lh = getParagraphLineHeight(p);
                sumLineH += lh;
                totalH += rect.height;
                if (rect.height >= lh * 5.2 || rect.height >= chatRect.height * 0.3) {
                    shouldMaskGroup = true;
                }
            }
            avgLineH = sumLineH / focusedParas.length;
            const groupHalfCore = avgLineH * 1.5 * safeCount;
            if (totalH > groupHalfCore * 2.2) {
                shouldMaskGroup = true;
            }
        }

        if (shouldMaskGroup) {
            targetViewportY = nextTargetY;
            if (currentViewportY === null) {
                currentViewportY = nextTargetY;
            }

            const halfCore = avgLineH * 1.5 * safeCount;
            const fadePx = settings.paraFeather ? Math.round(avgLineH * 1.6) : 4;

            for (const p of focusedParas) {
                const rect = p.getBoundingClientRect();
                if (rect.height <= 0) continue;

                activeMaskedSet.add(p);
                const localY = currentViewportY - rect.top;
                let state = paraAnimStates.get(p);

                if (!state) {
                    const currentOpacity = clamp(parseFloat(window.getComputedStyle(p).opacity) || paraDim, paraDim, 1);
                    state = {
                        coreAlpha: currentOpacity,
                        outsideAlpha: currentOpacity,
                        targetCore: 1,
                        targetOutside: paraDim,
                        halfCore,
                        fadePx,
                        frozenLocalY: localY,
                        isFocused: true,
                    };
                    paraAnimStates.set(p, state);
                    p.classList.add('adhd-yuki-mask-managed');
                    renderMaskState(p, state, rect, localY);
                } else {
                    state.isFocused = true;
                    state.targetCore = 1;
                    state.targetOutside = paraDim;
                    state.halfCore = halfCore;
                    state.fadePx = fadePx;
                    state.frozenLocalY = localY;
                }
            }
        }

        for (const [el, state] of paraAnimStates.entries()) {
            if (activeMaskedSet.has(el)) continue;
            const baseTarget = focusedSet.has(el) ? 1 : (nearSet.has(el) ? paraNear : paraDim);
            state.isFocused = false;
            state.targetCore = baseTarget;
            state.targetOutside = baseTarget;
        }

        if (paraAnimStates.size > 0) {
            ensureMaskAnimRunning();
        } else {
            currentViewportY = null;
            targetViewportY = null;
        }
    }

    function setFocusedRange(paras, anchorIdx, overrideTargetY = null) {
        if (!paras.length) return;
        const { start, end } = computeFocusedWindow(paras.length, anchorIdx, settings.paraCount);
        const safeAnchor = clamp(anchorIdx, 0, paras.length - 1);

        const nextFocused = paras.slice(start, end + 1);
        const nextNear = [];
        if (settings.paraFeather) {
            if (start - 1 >= 0) nextNear.push(paras[start - 1]);
            if (end + 1 < paras.length) nextNear.push(paras[end + 1]);
        }

        const nextFocusedSet = new Set(nextFocused);
        const nextNearSet = new Set(nextNear);

        focusedParas.forEach((el) => {
            if (!nextFocusedSet.has(el)) el.classList.remove('adhd-yuki-focused');
        });
        nearParas.forEach((el) => {
            if (!nextNearSet.has(el)) el.classList.remove('adhd-yuki-near');
        });

        nextFocused.forEach((el) => {
            el.classList.remove('adhd-yuki-near');
            el.classList.add('adhd-yuki-focused');
        });
        nextNear.forEach((el) => {
            el.classList.remove('adhd-yuki-focused');
            el.classList.add('adhd-yuki-near');
        });

        focusedParas = nextFocused;
        nearParas = nextNear;
        lastAnchorPara = paras[safeAnchor];
        syncLongParagraphMaskTargets(overrideTargetY);
    }

    function pickParagraphsNearTarget(skipHysteresis = false) {
        const chatEl = getChatEl();
        if (!chatEl || isSuspended) return;

        const paras = getAllChatParagraphs();
        if (!paras.length) return;

        const chatRect = chatEl.getBoundingClientRect();
        if (chatRect.height <= 0) return;

        const targetY = getEffectiveTargetY(chatEl, chatRect);

        if (!skipHysteresis && lastAnchorPara && document.body.contains(lastAnchorPara)) {
            const curIdx = paras.indexOf(lastAnchorPara);
            if (curIdx >= 0) {
                const curRect = lastAnchorPara.getBoundingClientRect();
                if (curRect.top <= targetY && curRect.bottom >= targetY) {
                    setFocusedRange(paras, curIdx, targetY);
                    return;
                }
            }
        }

        let bestIdx = -1;
        let bestDist = Infinity;

        for (let i = 0; i < paras.length; i += 1) {
            const p = paras[i];
            const rect = p.getBoundingClientRect();
            if (rect.bottom < chatRect.top || rect.top > chatRect.bottom) continue;

            if (rect.top <= targetY && rect.bottom >= targetY) {
                bestIdx = i;
                break;
            }
            const center = rect.top + rect.height / 2;
            let dist = Math.abs(center - targetY);
            if (!skipHysteresis && p === lastAnchorPara) {
                dist = Math.max(0, dist - 14);
            }
            if (dist < bestDist) {
                bestDist = dist;
                bestIdx = i;
            }
        }

        if (bestIdx >= 0) {
            setFocusedRange(paras, bestIdx, targetY);
        }
    }

    function applyFocus() {
        const root = document.documentElement;
        const { paraDim, paraNear } = getParaDimValues();

        root.style.setProperty('--adhd-yuki-para-dim', String(paraDim));
        root.style.setProperty('--adhd-yuki-para-near', String(paraNear));

        const paraActive = !isSuspended && Boolean(settings.focusEnabled);
        document.body.classList.toggle('adhd-yuki-para-focus', paraActive);

        if (paraActive) {
            if (!lastAnchorPara || !document.body.contains(lastAnchorPara)) {
                pickParagraphsNearTarget(true);
            } else {
                const paras = getAllChatParagraphs();
                const anchorIdx = paras.indexOf(lastAnchorPara);
                if (anchorIdx >= 0) {
                    setFocusedRange(paras, anchorIdx);
                } else {
                    pickParagraphsNearTarget(true);
                }
            }
        } else {
            clearFocusedParagraphs();
            lastAnchorPara = null;
        }
    }

    function scheduleScrollToLatestReplyTop() {
        if (!settings.scrollTopOnGen) return;
        if (scrollTopTimer) clearTimeout(scrollTopTimer);

        scrollTopTimer = setTimeout(() => {
            scrollTopTimer = null;
            if (!settings.scrollTopOnGen || isSuspended) return;

            const chatEl = getChatEl();
            if (!chatEl) return;

            const messages = chatEl.querySelectorAll('.mes');
            if (!messages.length) return;
            const latestMes = messages[messages.length - 1];
            if (latestMes.getAttribute('is_user') === 'true') return;

            const chatRect = chatEl.getBoundingClientRect();
            const mesRect = latestMes.getBoundingClientRect();
            const targetScrollTop = Math.max(0, chatEl.scrollTop + (mesRect.top - chatRect.top) - 8);

            if (settings.focusEnabled) {
                const paras = getAllChatParagraphs();
                const firstPara = latestMes.querySelector('.mes_text p');
                const firstIdx = firstPara ? paras.indexOf(firstPara) : -1;
                if (firstIdx >= 0) {
                    manualTapUntil = Date.now() + 900;
                    manualTargetY = chatRect.top + 48;
                    setFocusedRange(paras, firstIdx, manualTargetY);
                }
            }

            chatEl.scrollTo({
                top: targetScrollTop,
                behavior: 'smooth',
            });
        }, 140);
    }

    function syncFabVisibility() {
        fab.classList.toggle('is-disabled', !settings.fabEnabled);
        fab.classList.toggle('is-suspended', isSuspended);
        if (!settings.fabEnabled || isSuspended) {
            closePanel();
        } else {
            positionFab(fab, settings);
        }
    }

    function syncEnvironmentState() {
        isSuspended = isWelcomeScreen() || isAnyDrawerOpen();
        syncFabVisibility();
        applySpacing(settings, isSuspended);
        applyFocus();
        applyBoldAll(settings, isSuspended, false);
    }

    function scheduleEnvironmentCheck() {
        if (envRafId !== null) return;
        envRafId = requestAnimationFrame(() => {
            envRafId = null;
            syncEnvironmentState();
        });
    }

    function scheduleScrollUpdate() {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(() => {
            rafId = null;
            if (isSuspended || !settings.focusEnabled) return;
            if (settings.paraAutoFollow) {
                if (Date.now() >= manualTapUntil) {
                    manualTargetY = null;
                    pickParagraphsNearTarget(false);
                } else {
                    syncLongParagraphMaskTargets();
                }
            } else {
                syncLongParagraphMaskTargets();
            }
        });
    }

    function bindChatScrollListener() {
        const chatEl = getChatEl();
        if (!chatEl || chatEl.dataset.adhdYukiBound === '1') return;
        chatEl.dataset.adhdYukiBound = '1';

        chatEl.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
        chatEl.addEventListener('click', (e) => {
            if (isSuspended || !settings.focusEnabled) return;
            if (e.target.closest('a, button, input, textarea, select')) return;
            const para = e.target.closest('.mes_text p');
            if (!para || !chatEl.contains(para)) return;
            const paras = getAllChatParagraphs();
            const idx = paras.indexOf(para);
            if (idx < 0) return;
            manualTapUntil = Date.now() + 450;
            manualTargetY = e.clientY;
            setFocusedRange(paras, idx, e.clientY);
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

    function setStatusAll(text, isError = false) {
        controlRoots.forEach((root) => {
            const el = root.querySelector('[data-role="status"]');
            if (!el) return;
            el.textContent = text;
            el.classList.toggle('is-error', isError);
        });
    }

    function refreshAllIcons(url) {
        applyImage(fab, fabImg, fabFallback, url);
        controlRoots.forEach((root) => {
            const box = root.querySelector('[data-role="preview-box"]');
            const img = root.querySelector('[data-role="preview-img"]');
            const fb = root.querySelector('[data-role="preview-fallback"]');
            if (img) applyImage(box, img, fb, url);
        });
    }

    function syncPhonePreview(root, paraPos, paraCount) {
        const marker = root.querySelector('[data-role="phone-marker"]');
        if (marker) {
            marker.style.top = `${paraPos}%`;
        }
        const fakeParas = Array.from(root.querySelectorAll('[data-role="phone-para"]'));
        if (!fakeParas.length) return;

        const t = clamp((paraPos - 15) / (85 - 15), 0, 1);
        const anchorIdx = Math.round(t * (fakeParas.length - 1));
        const { start, end } = computeFocusedWindow(fakeParas.length, anchorIdx, paraCount);

        fakeParas.forEach((el, i) => {
            const isFocused = i >= start && i <= end;
            const isNear = Boolean(settings.paraFeather) && (i === start - 1 || i === end + 1);
            el.classList.toggle('is-focused', isFocused);
            el.classList.toggle('is-near', !isFocused && isNear);
        });
    }

    function syncAllUI() {
        const effectiveTheme = getEffectiveTheme();
        const themeLabel = effectiveTheme === 'night'
            ? '夜间'
            : (DAY_THEMES.find((t) => t.id === effectiveTheme)?.label || '素白');
        const fabSize = getFabSize(settings);
        const fabOpacity = clamp(Number(settings.fabOpacity ?? DEFAULT_SETTINGS.fabOpacity), 0.15, 1);
        const paraCount = clamp(Math.round(Number(settings.paraCount) || 1), 1, 3);
        const paraPos = clamp(Math.round(Number(settings.paraPosition ?? DEFAULT_SETTINGS.paraPosition)), 15, 85);
        const boldRatio = clamp(Number(settings.boldRatio ?? DEFAULT_SETTINGS.boldRatio), 0.1, 0.5);
        const iconUrl = settings.iconUrl || DEFAULT_ICON_URL;
        const isLocalIcon = /^data:image\//i.test(iconUrl);

        controlRoots.forEach((root) => {
            const themeStateVal = root.querySelector('[data-role="theme-state-val"]');
            if (themeStateVal) themeStateVal.textContent = themeLabel;

            root.querySelectorAll('[data-role="theme-btn"]').forEach((btn) => {
                btn.classList.toggle('is-active', btn.dataset.theme === settings.theme);
            });

            const autoNightToggle = root.querySelector('[data-role="auto-night-toggle"]');
            if (autoNightToggle) autoNightToggle.checked = Boolean(settings.autoNight);

            const forceNightToggle = root.querySelector('[data-role="force-night-toggle"]');
            if (forceNightToggle) forceNightToggle.checked = Boolean(settings.forceNight);

            const focusToggle = root.querySelector('[data-role="focus-toggle"]');
            if (focusToggle) focusToggle.checked = Boolean(settings.focusEnabled);

            const dimInput = root.querySelector('[data-role="dim-opacity"]');
            const dimVal = root.querySelector('[data-role="dim-opacity-val"]');
            if (dimInput) dimInput.value = String(settings.dimOpacity);
            if (dimVal) dimVal.textContent = `${Math.round(settings.dimOpacity * 100)}%`;

            const paraCountVal = root.querySelector('[data-role="para-count-val"]');
            if (paraCountVal) paraCountVal.textContent = `${paraCount} 段`;
            root.querySelectorAll('[data-role="para-count-btn"]').forEach((btn) => {
                btn.classList.toggle('is-active', Number(btn.dataset.count) === paraCount);
            });

            const paraPosVal = root.querySelector('[data-role="para-pos-val"]');
            if (paraPosVal) paraPosVal.textContent = `${paraPos}%`;
            syncPhonePreview(root, paraPos, paraCount);

            const paraLongLine = root.querySelector('[data-role="para-long-line"]');
            if (paraLongLine) paraLongLine.checked = Boolean(settings.paraLongLine);

            const paraFeather = root.querySelector('[data-role="para-feather"]');
            if (paraFeather) paraFeather.checked = Boolean(settings.paraFeather);

            const paraFollow = root.querySelector('[data-role="para-follow"]');
            if (paraFollow) paraFollow.checked = Boolean(settings.paraAutoFollow);

            const scrollTopToggle = root.querySelector('[data-role="scroll-top-toggle"]');
            if (scrollTopToggle) scrollTopToggle.checked = Boolean(settings.scrollTopOnGen);

            const boldToggle = root.querySelector('[data-role="bold-toggle"]');
            const boldRatioInput = root.querySelector('[data-role="bold-ratio"]');
            const boldRatioVal = root.querySelector('[data-role="bold-ratio-val"]');
            if (boldToggle) boldToggle.checked = Boolean(settings.boldEnabled);
            if (boldRatioInput) boldRatioInput.value = String(boldRatio);
            if (boldRatioVal) boldRatioVal.textContent = `${Math.round(boldRatio * 100)}%`;

            const spacingToggle = root.querySelector('[data-role="spacing-toggle"]');
            const lhInput = root.querySelector('[data-role="line-height"]');
            const lhVal = root.querySelector('[data-role="line-height-val"]');
            const pgInput = root.querySelector('[data-role="para-gap"]');
            const pgVal = root.querySelector('[data-role="para-gap-val"]');
            if (spacingToggle) spacingToggle.checked = Boolean(settings.spacingEnabled);
            if (lhInput) lhInput.value = String(settings.lineHeight);
            if (lhVal) lhVal.textContent = Number(settings.lineHeight).toFixed(2);
            if (pgInput) pgInput.value = String(settings.paraGap);
            if (pgVal) pgVal.textContent = `${Number(settings.paraGap).toFixed(1)}em`;

            const fabToggle = root.querySelector('[data-role="fab-toggle"]');
            if (fabToggle) fabToggle.checked = Boolean(settings.fabEnabled);

            const fabSizeInput = root.querySelector('[data-role="fab-size"]');
            const fabSizeVal = root.querySelector('[data-role="fab-size-val"]');
            if (fabSizeInput) fabSizeInput.value = String(fabSize);
            if (fabSizeVal) fabSizeVal.textContent = `${fabSize}px`;

            const fabOpacityInput = root.querySelector('[data-role="fab-opacity"]');
            const fabOpacityVal = root.querySelector('[data-role="fab-opacity-val"]');
            if (fabOpacityInput) fabOpacityInput.value = String(fabOpacity);
            if (fabOpacityVal) fabOpacityVal.textContent = `${Math.round(fabOpacity * 100)}%`;

            const iconInput = root.querySelector('[data-role="icon-input"]');
            if (iconInput && document.activeElement !== iconInput) {
                iconInput.value = isLocalIcon ? '' : iconUrl;
                iconInput.placeholder = isLocalIcon ? '当前使用本地上传的图片' : '或粘贴 https://... 图片链接';
            }
        });
    }

    function bindControlRoot(root) {
        if (root.dataset.adhdYukiCtrlBound === '1') return;
        root.dataset.adhdYukiCtrlBound = '1';

        const q = (role) => root.querySelector(`[data-role="${role}"]`);

        root.querySelectorAll('[data-role="theme-btn"]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (!VALID_DAY_THEMES.has(btn.dataset.theme)) return;
                settings.theme = btn.dataset.theme;
                settings.forceNight = false;
                applyTheme();
                syncAllUI();
                saveSettings();
            });
        });

        q('auto-night-toggle')?.addEventListener('change', (e) => {
            settings.autoNight = e.target.checked;
            applyTheme();
            syncAllUI();
            saveSettings();
        });

        q('force-night-toggle')?.addEventListener('change', (e) => {
            settings.forceNight = e.target.checked;
            applyTheme();
            syncAllUI();
            saveSettings();
        });

        q('focus-toggle')?.addEventListener('change', (e) => {
            settings.focusEnabled = e.target.checked;
            syncAllUI();
            applyFocus();
            saveSettings();
        });

        q('dim-opacity')?.addEventListener('input', (e) => {
            settings.dimOpacity = Number(e.target.value);
            settings.focusEnabled = true;
            syncAllUI();
            applyFocus();
            saveSettings();
        });

        root.querySelectorAll('[data-role="para-count-btn"]').forEach((btn) => {
            btn.addEventListener('click', () => {
                settings.paraCount = clamp(Number(btn.dataset.count) || 1, 1, 3);
                settings.focusEnabled = true;
                syncAllUI();
                if (!isSuspended) {
                    const paras = getAllChatParagraphs();
                    const anchorIdx = lastAnchorPara ? paras.indexOf(lastAnchorPara) : -1;
                    if (anchorIdx >= 0) {
                        setFocusedRange(paras, anchorIdx);
                    } else {
                        pickParagraphsNearTarget(true);
                    }
                }
                applyFocus();
                saveSettings();
            });
        });

        const phoneScreen = q('phone-screen');
        if (phoneScreen) {
            let dragPid = null;

            const updatePosFromEvent = (e) => {
                const rect = phoneScreen.getBoundingClientRect();
                if (rect.height <= 0) return;
                const ratio = clamp((e.clientY - rect.top) / rect.height, 0.15, 0.85);
                const nextPos = Math.round(ratio * 100);
                if (nextPos === settings.paraPosition && settings.focusEnabled) return;

                manualTargetY = null;
                settings.paraPosition = nextPos;
                settings.focusEnabled = true;
                syncAllUI();
                applyFocus();
                if (!isSuspended) {
                    pickParagraphsNearTarget(true);
                }
                saveSettings();
            };

            phoneScreen.addEventListener('pointerdown', (e) => {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                e.preventDefault();
                dragPid = e.pointerId;
                try {
                    phoneScreen.setPointerCapture(dragPid);
                } catch {
                }
                updatePosFromEvent(e);
            });

            phoneScreen.addEventListener('pointermove', (e) => {
                if (e.pointerId !== dragPid) return;
                updatePosFromEvent(e);
            });

            const stopPhoneDrag = (e) => {
                if (e.pointerId !== dragPid) return;
                try {
                    phoneScreen.releasePointerCapture(dragPid);
                } catch {
                }
                dragPid = null;
            };

            phoneScreen.addEventListener('pointerup', stopPhoneDrag);
            phoneScreen.addEventListener('pointercancel', stopPhoneDrag);
        }

        q('reset-para-pos')?.addEventListener('click', () => {
            manualTargetY = null;
            settings.paraPosition = DEFAULT_SETTINGS.paraPosition;
            syncAllUI();
            applyFocus();
            if (!isSuspended) {
                pickParagraphsNearTarget(true);
            }
            saveSettings();
        });

        q('para-long-line')?.addEventListener('change', (e) => {
            settings.paraLongLine = e.target.checked;
            syncAllUI();
            applyFocus();
            saveSettings();
        });

        q('para-feather')?.addEventListener('change', (e) => {
            settings.paraFeather = e.target.checked;
            syncAllUI();
            applyFocus();
            saveSettings();
        });

        q('para-follow')?.addEventListener('change', (e) => {
            settings.paraAutoFollow = e.target.checked;
            syncAllUI();
            if (settings.paraAutoFollow) pickParagraphsNearTarget(true);
            saveSettings();
        });

        q('scroll-top-toggle')?.addEventListener('change', (e) => {
            settings.scrollTopOnGen = e.target.checked;
            syncAllUI();
            saveSettings();
        });

        q('bold-toggle')?.addEventListener('change', (e) => {
            settings.boldEnabled = e.target.checked;
            syncAllUI();
            applyBoldAll(settings, isSuspended, true);
            saveSettings();
        });

        q('bold-ratio')?.addEventListener('input', (e) => {
            settings.boldRatio = Number(e.target.value);
            settings.boldEnabled = true;
            syncAllUI();
            applyBoldAll(settings, isSuspended, true);
            saveSettings();
        });

        q('bold-reroll')?.addEventListener('click', () => {
            settings.boldSeed = (Number(settings.boldSeed) || 1) + 1;
            settings.boldEnabled = true;
            syncAllUI();
            applyBoldAll(settings, isSuspended, true);
            saveSettings();
        });

        q('spacing-toggle')?.addEventListener('change', (e) => {
            settings.spacingEnabled = e.target.checked;
            syncAllUI();
            applySpacing(settings, isSuspended);
            saveSettings();
        });

        q('line-height')?.addEventListener('input', (e) => {
            settings.lineHeight = Number(e.target.value);
            settings.spacingEnabled = true;
            syncAllUI();
            applySpacing(settings, isSuspended);
            saveSettings();
        });

        q('para-gap')?.addEventListener('input', (e) => {
            settings.paraGap = Number(e.target.value);
            settings.spacingEnabled = true;
            syncAllUI();
            applySpacing(settings, isSuspended);
            saveSettings();
        });

        q('reset-spacing')?.addEventListener('click', () => {
            settings.lineHeight = DEFAULT_SETTINGS.lineHeight;
            settings.paraGap = DEFAULT_SETTINGS.paraGap;
            syncAllUI();
            applySpacing(settings, isSuspended);
            saveSettings();
        });

        q('fab-toggle')?.addEventListener('change', (e) => {
            settings.fabEnabled = e.target.checked;
            syncAllUI();
            syncFabVisibility();
            saveSettings();
        });

        q('fab-size')?.addEventListener('input', (e) => {
            settings.fabSize = Number(e.target.value);
            applyFabAppearance(settings);
            positionFab(fab, settings);
            syncAllUI();
            saveSettings();
        });

        q('fab-opacity')?.addEventListener('input', (e) => {
            settings.fabOpacity = Number(e.target.value);
            applyFabAppearance(settings);
            syncAllUI();
            saveSettings();
        });

        const iconFile = q('icon-file');
        const uploadBtn = q('upload-icon');
        uploadBtn?.addEventListener('click', () => {
            iconFile?.click();
        });

        iconFile?.addEventListener('change', async () => {
            const file = iconFile.files?.[0];
            iconFile.value = '';
            if (!file) return;
            setStatusAll('正在处理图片...');
            try {
                const dataUrl = await compressImageToDataUrl(file, 160);
                settings.iconUrl = dataUrl;
                refreshAllIcons(dataUrl);
                syncAllUI();
                saveSettings();
                setStatusAll('本地图标已上传并保存');
            } catch (err) {
                setStatusAll(err?.message || '上传失败，请换一张图片重试', true);
            }
        });

        const iconInput = q('icon-input');
        iconInput?.addEventListener('keydown', (e) => e.stopPropagation());
        iconInput?.addEventListener('input', () => {
            const val = iconInput.value.trim();
            applyImage(q('preview-box'), q('preview-img'), q('preview-fallback'), val || settings.iconUrl || DEFAULT_ICON_URL);
            setStatusAll('');
        });

        q('save-icon')?.addEventListener('click', () => {
            const val = (iconInput?.value || '').trim();
            if (!val) {
                setStatusAll('请先粘贴图片链接，或点击上方本地上传', true);
                return;
            }
            if (!isValidIconUrl(val)) {
                setStatusAll('链接格式不正确，需要以 https:// 或 http:// 开头', true);
                return;
            }
            settings.iconUrl = val;
            refreshAllIcons(val);
            syncAllUI();
            saveSettings();
            setStatusAll('链接已保存');
        });

        q('reset-icon')?.addEventListener('click', () => {
            settings.iconUrl = DEFAULT_ICON_URL;
            refreshAllIcons(DEFAULT_ICON_URL);
            syncAllUI();
            saveSettings();
            setStatusAll('已恢复默认图标');
        });
    }

    bindControlRoot(panel);
    mountExtensionDrawer();
    bindChatScrollListener();
    observeEnvironment();
    applyTheme();
    syncAllUI();
    refreshAllIcons(settings.iconUrl || DEFAULT_ICON_URL);
    positionFab(fab, settings);
    syncEnvironmentState();

    if (darkMedia) {
        const onSchemeChange = () => {
            applyTheme();
            syncAllUI();
        };
        if (darkMedia.addEventListener) {
            darkMedia.addEventListener('change', onSchemeChange);
        } else if (darkMedia.addListener) {
            darkMedia.addListener(onSchemeChange);
        }
    }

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

    const refreshAfterMessage = (mesId) => {
        bindChatScrollListener();
        scheduleEnvironmentCheck();
        if (settings.boldEnabled && !isSuspended) {
            requestAnimationFrame(() => {
                if (mesId !== undefined && mesId !== null) {
                    const mesText = document.querySelector(`#chat .mes[mesid="${mesId}"] .mes_text`);
                    if (mesText) {
                        applyBoldToMesText(mesText, settings, true);
                        return;
                    }
                }
                applyBoldAll(settings, isSuspended, false);
            });
        }
    };

    eventSource.on(event_types.CHAT_CHANGED, () => {
        if (scrollTopTimer) {
            clearTimeout(scrollTopTimer);
            scrollTopTimer = null;
        }
        lastAnchorPara = null;
        manualTargetY = null;
        clearFocusedParagraphs();
        bindChatScrollListener();
        scheduleEnvironmentCheck();
    });
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, refreshAfterMessage);
    eventSource.on(event_types.USER_MESSAGE_RENDERED, refreshAfterMessage);
    eventSource.on(event_types.MESSAGE_EDITED, refreshAfterMessage);
    eventSource.on(event_types.MESSAGE_SWIPED, refreshAfterMessage);
    eventSource.on(event_types.GENERATION_ENDED, () => {
        requestAnimationFrame(() => {
            if (settings.boldEnabled && !isSuspended) {
                applyBoldAll(settings, isSuspended, false);
            }
            scheduleEnvironmentCheck();
            scheduleScrollToLatestReplyTop();
        });
    });
}

const { eventSource, event_types } = SillyTavern.getContext();
eventSource.on(event_types.APP_READY, initExtension);
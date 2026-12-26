// ─── sticky.js ───────────────────────────────────────────────────────────────
// /sticky — 포스트잇 메모 패널 (내용은 extensionSettings, UI 상태는 localStorage 저장).

import { SlashCommandParser } from '/scripts/slash-commands/SlashCommandParser.js';
import { SlashCommand } from '/scripts/slash-commands/SlashCommand.js';
import { raiseToTop, wsSettings, saveWsSettings, copyText } from './state.js';
import { makeDraggable } from './panel-ui.js';
import { escapeHTML } from './utils.js';

const STORAGE_KEY = 'slashieSticky';

const DEFAULT_W = 260, DEFAULT_H = 300;
const MIN_W = 160, MIN_H = 32;
const EDGE_MARGIN = 14;
const INITIAL_TOP_MARGIN = 40;

function loadStickyText() {
    try {
        const raw = SillyTavern.getContext().extensionSettings?.[STORAGE_KEY];
        return typeof raw?.text === 'string' ? raw.text : '';
    } catch { return ''; }
}

export const stickyData = { text: '', ...wsSettings.sticky };

function persistStickyText(immediate = false) {
    try {
        const ctx = SillyTavern.getContext();
        if (!ctx.extensionSettings) return;
        ctx.extensionSettings[STORAGE_KEY] = { text: stickyData.text };
        ctx.saveSettingsDebounced?.();
        if (immediate) ctx.saveSettingsDebounced?.flush?.();
    } catch { }
}

export function persistStickyUI() {
    Object.assign(wsSettings.sticky, {
        rgb: stickyData.rgb, alpha: stickyData.alpha,
        left: stickyData.left, top: stickyData.top,
        width: stickyData.width, height: stickyData.height,
        scrollTop: stickyData.scrollTop, open: stickyData.open,
    });
    saveWsSettings();
}

export function applyStickyColor() {
    document.documentElement.style.setProperty('--ws-sticky-color', stickyData.rgb);
    document.documentElement.style.setProperty('--ws-sticky-opacity', String(stickyData.alpha / 100));
}

function clampGeometry(left, top, width, height) {
    const w = Math.min(Math.max(width, MIN_W), window.innerWidth - EDGE_MARGIN * 2);
    const h = Math.min(Math.max(height, MIN_H), window.innerHeight - EDGE_MARGIN * 2);
    let l = Math.max(EDGE_MARGIN, Math.min(left, window.innerWidth - w - EDGE_MARGIN));
    let t = Math.max(EDGE_MARGIN, Math.min(top, window.innerHeight - h - EDGE_MARGIN));
    return { left: l, top: t, width: w, height: h };
}

let _panel = null, _textarea = null;
let _idleTimer = null;

// 모바일·HTTP 호환: navigator.clipboard 실패 시 execCommand 폴백은 copyText가 처리
async function copyCodeToClipboard(text) {
    const ok = await copyText(text, false);
    if (ok) toastr.info('코드를 복사했습니다.', '', { timeOut: 1500 });
    else toastr.warning('복사에 실패했습니다.', '', { timeOut: 2000 });
}

// 마크다운(코드블럭, 제목, 목록, 취소선, 볼드, 이탤릭, 인라인 코드) + 안전한 인라인 HTML 렌더링
const SAFE_INLINE_TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'del', 'mark', 'br', 'small', 'sub', 'sup', 'span']);

function escapeAttrValue(v) {
    return String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderInlineMarkdown(line) {
    const tokens = [];
    const stash = (html) => {
        tokens.push(html);
        return `\u0000WSINL${tokens.length - 1}\u0000`;
    };

    // 1) 인라인 코드 보호
    let s = line.replace(/`([^`\n]+)`/g, (_, code) => stash(`<code class="ws-sticky-inline-code">${escapeHTML(code)}</code>`));

    // 2) 안전한 인라인 HTML 태그만 허용 (on* 속성 및 위험 스타일 제거)
    s = s.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g, (full, slash, rawTag, attrs) => {
        const tag = rawTag.toLowerCase();
        if (!SAFE_INLINE_TAGS.has(tag)) return escapeHTML(full);
        if (slash) return tag === 'br' ? '' : stash(`</${tag}>`);
        if (tag === 'br') return stash('<br>');
        let safeAttrs = '';
        if (tag === 'span' && attrs) {
            const clsMatch = attrs.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
            if (clsMatch) safeAttrs += ` class="${escapeAttrValue(clsMatch[1] ?? clsMatch[2] ?? clsMatch[3] ?? '')}"`;
            const styleMatch = attrs.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
            if (styleMatch) {
                const rawStyle = styleMatch[1] ?? styleMatch[2] ?? '';
                if (!/url\s*\(|expression\s*\(|javascript:/i.test(rawStyle)) {
                    safeAttrs += ` style="${escapeAttrValue(rawStyle)}"`;
                }
            }
        }
        return stash(`<${tag}${safeAttrs}>`);
    });

    // 3) 나머지 텍스트 이스케이프
    s = escapeHTML(s);

    // 4) 인라인 마크다운
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');

    // 5) 플레이스홀더 복원
    return s.replace(/\u0000WSINL(\d+)\u0000/g, (_, i) => tokens[Number(i)] ?? '');
}

function renderStickyMarkdown(raw) {
    if (!raw) return '';
    const blocks = [];
    let text = String(raw).replace(/```[^\n`]*\n?([\s\S]*?)```/g, (full, code) => {
        const idx = blocks.length;
        blocks.push(code.replace(/^\r?\n/, '').replace(/\r?\n$/, ''));
        const extraNewlines = (full.match(/\n/g) || []).length;
        return `\u0000WSCODE${idx}\u0000${'\n'.repeat(extraNewlines)}`;
    });

    const lines = text.split(/\r?\n/);
    const out = [];
    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const line = lines[lineIdx];
        const codeOnly = line.match(/^\u0000WSCODE(\d+)\u0000$/);
        if (codeOnly) {
            out.push(line);
            continue;
        }
        if (/^###\s+/.test(line)) {
            out.push(`<div class="ws-md-h3">${renderInlineMarkdown(line.replace(/^###\s+/, ''))}</div>`);
        } else if (/^##\s+/.test(line)) {
            out.push(`<div class="ws-md-h2">${renderInlineMarkdown(line.replace(/^##\s+/, ''))}</div>`);
        } else if (/^#\s+/.test(line)) {
            out.push(`<div class="ws-md-h1">${renderInlineMarkdown(line.replace(/^#\s+/, ''))}</div>`);
        } else {
            const checkMatch = line.match(/^(\s*)[-*]\s+\[([ xX])\]\s+(.*)$/);
            if (checkMatch) {
                const indentSpaces = checkMatch[1].replace(/\t/g, '  ').length;
                const indentPx = Math.min(8, Math.floor(indentSpaces / 2)) * 16;
                const checked = checkMatch[2].toLowerCase() === 'x';
                out.push(`<div class="ws-md-check" style="padding-left:${indentPx}px"><input type="checkbox" class="ws-md-checkbox" data-line="${lineIdx}"${checked ? ' checked' : ''} /><span class="ws-md-check-body${checked ? ' is-done' : ''}">${renderInlineMarkdown(checkMatch[3])}</span></div>`);
                continue;
            }
            const liMatch = line.match(/^(\s*)[-*]\s+(.*)$/);
            if (liMatch) {
                const indentSpaces = liMatch[1].replace(/\t/g, '  ').length;
                const indentPx = Math.min(8, Math.floor(indentSpaces / 2)) * 16;
                out.push(`<div class="ws-md-li" style="padding-left:${indentPx}px"><span class="ws-md-bullet">•</span><span class="ws-md-li-body">${renderInlineMarkdown(liMatch[2])}</span></div>`);
            } else if (line.trim() === '') {
                out.push('<div class="ws-md-blank"></div>');
            } else {
                const leadMatch = line.match(/^(\s+)/);
                const leadSpaces = leadMatch ? leadMatch[1].replace(/\t/g, '  ').length : 0;
                const padStyle = leadSpaces > 0 ? ` style="padding-left:${Math.min(8, Math.floor(leadSpaces / 2)) * 16}px"` : '';
                out.push(`<div class="ws-md-p"${padStyle}>${renderInlineMarkdown(leadSpaces > 0 ? line.slice(leadMatch[1].length) : line)}</div>`);
            }
        }
    }

    return out.join('').replace(/\u0000WSCODE(\d+)\u0000/g, (_, i) => {
        const codeRaw = blocks[Number(i)] ?? '';
        return `<div class="ws-sticky-codeblock"><pre><code>${escapeHTML(codeRaw)}</code></pre>` +
            `<button class="ws-sticky-code-copy" type="button" data-code="${encodeURIComponent(codeRaw)}" title="복사"><i class="fa-solid fa-copy"></i></button></div>`;
    });
}

function toggleChecklistLine(text, lineIdx, checked) {
    const lines = String(text ?? '').split(/\r?\n/);
    if (lineIdx < 0 || lineIdx >= lines.length) return text;
    const updated = lines[lineIdx].replace(/^(\s*[-*]\s+\[)[ xX](\]\s+)/, `$1${checked ? 'x' : ' '}$2`);
    if (updated === lines[lineIdx]) return text;
    lines[lineIdx] = updated;
    return lines.join('\n');
}

// 사용 중일 때만 상단 제어 버튼 표시
function showStickyControls() {
    if (!_panel) return;
    _panel.classList.add('ws-sticky-active');
    if (_idleTimer) clearTimeout(_idleTimer);
    // 포커스 유지 중에는 숨기지 않음
    _idleTimer = setTimeout(() => {
        if (_textarea && document.activeElement === _textarea) return;
        _panel?.classList.remove('ws-sticky-active');
    }, 3500);
}

function buildIconBtn(faClass, title) {
    const b = document.createElement('button'); b.className = 'ws-sticky-icon-btn'; b.title = title;
    b.innerHTML = `<i class="${faClass}"></i>`;
    b.addEventListener('pointerdown', e => e.stopPropagation()); // 드래그 시작 안 되게
    return b;
}

function closeStickyPanel(saveScroll = true, skipPersist = false) {
    if (!_panel) return;
    if (saveScroll && _textarea) stickyData.scrollTop = _textarea.scrollTop;
    stickyData.open = false;
    if (!skipPersist) persistStickyUI();
    if (_idleTimer) clearTimeout(_idleTimer);
    _panel.remove();
    _panel = null; _textarea = null;
}

export function resetStickyUI() {
    Object.assign(stickyData, wsSettings.sticky);
    applyStickyColor();
    closeStickyPanel(false, true);
}

function openStickyPanel() {
    if (_panel) { raiseToTop(_panel); return; }
    applyStickyColor();

    const panel = document.createElement('div'); panel.id = 'ws-sticky-panel';
    const hasPos = stickyData.left !== null && stickyData.top !== null;
    const initW = stickyData.width || DEFAULT_W, initH = stickyData.height || DEFAULT_H;
    // 최초 기본 위치: 화면 우상단
    const initLeft = hasPos ? stickyData.left : (window.innerWidth - initW - EDGE_MARGIN);
    const initTop = hasPos ? stickyData.top : INITIAL_TOP_MARGIN;
    const g = clampGeometry(initLeft, initTop, initW, initH);
    panel.style.left = `${g.left}px`; panel.style.top = `${g.top}px`;
    panel.style.width = `${g.width}px`; panel.style.height = `${g.height}px`;

    // ST 드로어 외부 클릭 닫기 방지
    ['pointerdown', 'mousedown', 'click', 'touchstart'].forEach(evt => {
        panel.addEventListener(evt, e => e.stopPropagation());
    });
    panel.addEventListener('pointerdown', (e) => {
        raiseToTop(panel);
        showStickyControls();
        if (e.target && e.target.tagName === 'TEXTAREA') {
            requestAnimationFrame(() => e.target.focus());
        }
    });

    const dragbar = document.createElement('div'); dragbar.className = 'ws-sticky-dragbar';
    const previewBtn = buildIconBtn('fa-solid fa-code', '코드 보기');
    const saveBtn = buildIconBtn('fa-solid fa-floppy-disk', '저장');
    const closeBtn = buildIconBtn('fa-solid fa-xmark', '닫기');
    saveBtn.addEventListener('click', () => {
        stickyData.text = _textarea.value;
        persistStickyText(true);
        toastr.info('저장했습니다.', '', { timeOut: 1500 });
    });
    closeBtn.addEventListener('click', () => closeStickyPanel());
    dragbar.appendChild(previewBtn); dragbar.appendChild(saveBtn); dragbar.appendChild(closeBtn);
    panel.appendChild(dragbar);
    makeDraggable(panel, dragbar);

    const textarea = document.createElement('textarea');
    textarea.value = stickyData.text;
    textarea.placeholder = '메모를 입력하세요';
    textarea.autocomplete = 'off'; textarea.autocorrect = 'off'; textarea.autocapitalize = 'off'; textarea.spellcheck = false;
    textarea.maxLength = 1000000;
    textarea.addEventListener('input', () => { stickyData.text = textarea.value; persistStickyText(); });
    textarea.addEventListener('focus', () => showStickyControls());
    textarea.addEventListener('blur', () => showStickyControls());
    panel.appendChild(textarea);
    requestAnimationFrame(() => { textarea.scrollTop = stickyData.scrollTop || 0; });

    // 미리보기 — 편집(textarea) ↔ 렌더링(div) 전환. 코드블럭 복사 버튼은 이벤트 위임으로 한 번만 등록.
    const preview = document.createElement('div'); preview.className = 'ws-sticky-preview'; preview.style.display = 'none';
    preview.addEventListener('click', e => {
        const btn = e.target.closest('.ws-sticky-code-copy'); if (!btn) return;
        copyCodeToClipboard(decodeURIComponent(btn.dataset.code || ''));
    });
    preview.addEventListener('change', e => {
        const cb = e.target.closest('.ws-md-checkbox');
        if (!cb) return;
        const lineIdx = Number(cb.dataset.line);
        const nextText = toggleChecklistLine(textarea.value, lineIdx, cb.checked);
        if (nextText === textarea.value) return;
        const prevScroll = preview.scrollTop;
        textarea.value = nextText;
        stickyData.text = nextText;
        persistStickyText();
        preview.innerHTML = renderStickyMarkdown(nextText);
        preview.scrollTop = prevScroll;
    });
    panel.appendChild(preview);
    let isPreview = false;
    let savedScrollTop = 0;
    previewBtn.addEventListener('click', () => {
        isPreview = !isPreview;
        previewBtn.classList.toggle('ws-sticky-icon-active', isPreview);
        if (isPreview) {
            savedScrollTop = textarea.scrollTop;
            preview.innerHTML = renderStickyMarkdown(textarea.value);
            textarea.style.display = 'none'; preview.style.display = 'block';
            previewBtn.title = '편집으로 돌아가기';
        } else {
            preview.style.display = 'none'; textarea.style.display = '';
            previewBtn.title = '코드 보기';
            requestAnimationFrame(() => { textarea.scrollTop = savedScrollTop; });
        }
    });

    // 상단을 제외한 3면(좌, 우, 하단) 및 하단 모서리 자유 리사이즈 (티나는 핸들 아이콘 없이 자연스럽게)
    let activeResize = null;
    const createResizer = (dir, css, cursor) => {
        const el = document.createElement('div');
        el.className = `ws-sticky-resizer ws-sticky-resizer-${dir}`;
        el.style.cssText = `position:absolute;z-index:10;background:transparent;cursor:${cursor};touch-action:none;${css}`;
        el.addEventListener('pointerdown', e => {
            e.stopPropagation();
            e.preventDefault();
            showStickyControls();
            try { el.setPointerCapture(e.pointerId); } catch { }
            const rect = panel.getBoundingClientRect();
            activeResize = {
                dir,
                sx: e.clientX,
                sy: e.clientY,
                initLeft: rect.left,
                initTop: rect.top,
                initW: panel.offsetWidth,
                initH: panel.offsetHeight,
            };
        });
        el.addEventListener('pointermove', e => {
            if (!activeResize || activeResize.dir !== dir) return;
            const dx = e.clientX - activeResize.sx;
            const dy = e.clientY - activeResize.sy;
            let newW = activeResize.initW;
            let newH = activeResize.initH;
            const effMinW = Math.min(MIN_W, activeResize.initW, Math.max(100, window.innerWidth - EDGE_MARGIN * 2));
            const effMinH = Math.min(MIN_H, activeResize.initH, Math.max(100, window.innerHeight - EDGE_MARGIN * 2));

            if (dir.includes('r')) {
                const maxW = Math.max(effMinW, window.innerWidth - activeResize.initLeft - EDGE_MARGIN);
                newW = Math.min(Math.max(activeResize.initW + dx, effMinW), maxW);
            }
            if (dir.includes('b')) {
                const maxH = Math.max(effMinH, window.innerHeight - activeResize.initTop - EDGE_MARGIN);
                newH = Math.min(Math.max(activeResize.initH + dy, effMinH), maxH);
            }
            if (dir.includes('l')) {
                const maxDelta = Math.max(0, activeResize.initW - effMinW);
                const minDelta = Math.min(0, -(activeResize.initLeft - EDGE_MARGIN));
                const actualDx = Math.min(Math.max(dx, minDelta), maxDelta);
                newW = activeResize.initW - actualDx;
                const newLeft = activeResize.initLeft + actualDx;
                panel.style.left = `${newLeft}px`;
            }

            panel.style.width = `${newW}px`;
            panel.style.height = `${newH}px`;
        });
        const onEnd = () => {
            if (!activeResize || activeResize.dir !== dir) return;
            activeResize = null;
            const rect = panel.getBoundingClientRect();
            stickyData.left = rect.left;
            stickyData.top = rect.top;
            stickyData.width = panel.offsetWidth;
            stickyData.height = panel.offsetHeight;
            persistStickyUI();
        };
        el.addEventListener('pointerup', onEnd);
        el.addEventListener('pointercancel', onEnd);
        panel.appendChild(el);
    };

    createResizer('r', 'right:0;top:28px;bottom:14px;width:4px;', 'ew-resize');
    createResizer('b', 'left:10px;right:10px;bottom:0;height:8px;', 'ns-resize');
    createResizer('l', 'left:0;top:28px;bottom:10px;width:8px;', 'ew-resize');
    createResizer('rb', 'right:0;bottom:0;width:14px;height:14px;', 'nwse-resize');
    createResizer('lb', 'left:0;bottom:0;width:14px;height:14px;', 'nesw-resize');

    document.body.appendChild(panel);
    raiseToTop(panel);
    _panel = panel; _textarea = textarea;

    // 드래그 종료 시 최종 좌표 클램프 및 저장
    dragbar.addEventListener('pointerdown', () => showStickyControls());
    dragbar.addEventListener('pointerup', () => {
        const rect = panel.getBoundingClientRect();
        const g2 = clampGeometry(rect.left, rect.top, rect.width, rect.height);
        panel.style.left = `${g2.left}px`; panel.style.top = `${g2.top}px`;
        stickyData.left = g2.left; stickyData.top = g2.top;
        persistStickyUI();
    });

    stickyData.open = true;
    persistStickyUI();
}

function toggleStickyPanel() {
    if (_panel) closeStickyPanel();
    else openStickyPanel();
}

function registerStickyCommand() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'sticky', helpString: 'Toggle sticky note panel.',
        callback: () => { toggleStickyPanel(); return ''; },
    }));
}

export async function initSticky() {
    const text = loadStickyText();
    if (text) stickyData.text = text;
    applyStickyColor();
    registerStickyCommand();
    // 지난 세션에 열려있었으면 그대로 이어서 열어줌
    if (stickyData.open) openStickyPanel();
}

// ─── /stickypad (2-column structured notepad saved in user/files/) ───────────
const STICKYPAD_FILE_NAME = 'slashie-stickypad.json';
const STICKYPAD_FILE_URL = `/user/files/${STICKYPAD_FILE_NAME}`;
const STICKYPAD_UI_KEY = 'ws-stickypad-ui-v2';
const SP_DEFAULT_W = 680, SP_DEFAULT_H = 750;
const SP_MIN_W = 320, SP_MIN_H = 240;
const SP_MAX_DEPTH = 4;

let _padPanel = null;
let _padData = null;
let _padPersistQueue = Promise.resolve();
let _padSaveTimer = null;
let _padLoaded = false;

function encodeBase64Utf8(str) {
    const bytes = new TextEncoder().encode(String(str ?? ''));
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
}

function getStHeaders() {
    try {
        const ctx = SillyTavern.getContext();
        if (typeof ctx?.getRequestHeaders === 'function') return ctx.getRequestHeaders();
    } catch {}
    return { 'Content-Type': 'application/json' };
}

function genSpId() {
    return `sp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function deriveSpTitle(content) {
    const raw = String(content || '').trim();
    if (!raw) return '새 메모';
    const firstLine = raw.split(/\r?\n/).find(l => l.trim().length > 0)?.trim() || raw;
    const m = firstLine.match(/^.+?[.!?。！？](?=\s|$)/);
    const candidate = (m ? m[0] : firstLine).trim();
    return candidate.length > 36 ? `${candidate.slice(0, 35)}…` : candidate;
}

function normalizeSpData(raw) {
    const notes = Array.isArray(raw?.notes)
        ? raw.notes
            .filter(n => n && typeof n === 'object' && typeof n.id === 'string')
            .map(n => {
                const item = {
                    id: n.id,
                    title: typeof n.title === 'string' ? n.title : '',
                    content: typeof n.content === 'string' ? n.content : '',
                    depth: Math.max(0, Math.min(SP_MAX_DEPTH, Number(n.depth) || 0)),
                    updatedAt: Number(n.updatedAt) || Date.now(),
                };
                if (n.highlighted) item.highlighted = true;
                return item;
            })
        : [];
    if (notes.length === 0) {
        notes.push({ id: genSpId(), title: '', content: '', depth: 0, updatedAt: Date.now() });
    }
    const activeId = notes.some(n => n.id === raw?.activeId) ? raw.activeId : notes[0].id;
    return { version: 1, activeId, notes };
}

async function loadSpFromServer() {
    if (_padLoaded && _padData) return _padData;
    try {
        const vr = await fetch('/api/files/verify', {
            method: 'POST',
            headers: getStHeaders(),
            body: JSON.stringify({ urls: [`user/files/${STICKYPAD_FILE_NAME}`] }),
        });
        const vd = vr.ok ? await vr.json() : null;
        if (vd?.[`user/files/${STICKYPAD_FILE_NAME}`]) {
            const res = await fetch(`${STICKYPAD_FILE_URL}?t=${Date.now()}`, { cache: 'no-store' });
            if (res.ok) {
                _padData = normalizeSpData(await res.json());
                _padLoaded = true;
                return _padData;
            }
        }
    } catch {}
    _padData = normalizeSpData(null);
    _padLoaded = true;
    return _padData;
}

function saveSpToServer() {
    if (!_padData) return Promise.resolve();
    const payload = JSON.stringify(_padData);
    _padPersistQueue = _padPersistQueue.then(async () => {
        try {
            const res = await fetch('/api/files/upload', {
                method: 'POST',
                headers: getStHeaders(),
                body: JSON.stringify({
                    name: STICKYPAD_FILE_NAME,
                    data: encodeBase64Utf8(payload),
                }),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
        } catch (err) {
            console.warn('[Slashie/stickypad] save failed:', err);
        }
    });
    return _padPersistQueue;
}

function scheduleSpSave() {
    if (_padSaveTimer) clearTimeout(_padSaveTimer);
    _padSaveTimer = setTimeout(() => {
        _padSaveTimer = null;
        void saveSpToServer();
    }, 450);
}

function loadSpUi() {
    try { return JSON.parse(localStorage.getItem(STICKYPAD_UI_KEY) || '{}') || {}; } catch { return {}; }
}

function saveSpUi(panel) {
    if (!panel) return;
    try {
        localStorage.setItem(STICKYPAD_UI_KEY, JSON.stringify({
            width: Math.round(panel.offsetWidth),
            height: Math.round(panel.offsetHeight),
            toolbarCollapsed: Boolean(panel.querySelector('.ws-sp-toolbar')?.classList.contains('is-collapsed')),
        }));
    } catch {}
}

function getSafeCenteredGeometry(initW, initH) {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const vpLeft = vv && Number.isFinite(vv.offsetLeft) ? vv.offsetLeft : 0;
    const vpTop = vv && Number.isFinite(vv.offsetTop) ? vv.offsetTop : 0;
    const vpW = (vv && vv.width > 0) ? vv.width : window.innerWidth;
    const vpH = (vv && vv.height > 0) ? vv.height : window.innerHeight;

    let safeTopMin = vpTop + 68;
    for (const sel of ['#top-bar', '#top-settings-holder', '#extensionTopBar']) {
        const el = document.querySelector(sel);
        if (!el) continue;
        try {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden') continue;
            const r = el.getBoundingClientRect();
            if (r.height > 0 && r.height <= 96 && r.top <= vpTop + 24) {
                safeTopMin = Math.max(safeTopMin, Math.ceil(r.bottom) + 10);
            }
        } catch {}
    }

    const w = Math.min(Math.max(initW, SP_MIN_W), Math.max(SP_MIN_W, vpW - EDGE_MARGIN * 2));
    const maxAvailH = Math.max(SP_MIN_H, vpTop + vpH - safeTopMin - EDGE_MARGIN);
    const h = Math.min(Math.max(initH, SP_MIN_H), maxAvailH);
    const left = Math.max(vpLeft + EDGE_MARGIN, Math.round(vpLeft + (vpW - w) / 2));
    const top = Math.max(safeTopMin, Math.round(vpTop + (vpH - h) / 2));
    return { left, top, width: w, height: h };
}

function injectStickypadCSS() {
    document.getElementById('ws-stickypad-css')?.remove();
    const style = document.createElement('style');
    style.id = 'ws-stickypad-css';
    style.textContent = `
        #ws-stickypad-panel {
            position: fixed;
            z-index: 20000;
            display: flex;
            flex-direction: column;
            border-radius: 14px;
            border: 1px solid var(--ws-border, #e6e4de);
            background: var(--ws-panel, #ffffff);
            color: var(--ws-text, #37352f);
            box-shadow: 0 14px 40px rgba(0, 0, 0, 0.16), 0 2px 8px rgba(0, 0, 0, 0.06);
            overflow: hidden;
            box-sizing: border-box;
            font-family: inherit;
        }
        .ws-sp-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 8px 12px;
            background: #fbfaf7;
            border-bottom: 1px solid #eceae4;
            cursor: grab;
            touch-action: none;
            user-select: none;
            flex: 0 0 auto;
        }
        .ws-sp-header-left {
            display: flex;
            align-items: center;
            gap: 8px;
            font-weight: 700;
            font-size: 13.5px;
            color: #37352f;
            min-width: 0;
        }
        .ws-sp-header-right {
            display: flex;
            align-items: center;
            gap: 4px;
            flex: 0 0 auto;
        }
        #ws-stickypad-panel .ws-sticky-icon-btn {
            color: #5a574f;
            width: 26px;
            height: 26px;
            border-radius: 7px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            background: transparent;
            border: none;
            transition: background-color 120ms ease, color 120ms ease;
        }
        #ws-stickypad-panel .ws-sticky-icon-btn:hover {
            background: #efede7;
            color: #2f2d28;
        }
        #ws-stickypad-panel .ws-sp-close-btn:hover {
            background: #fdecec;
            color: #d94848;
        }
        #ws-stickypad-panel .ws-sticky-icon-btn.ws-sticky-icon-active {
            background: #fef6d8;
            color: #8f6b00;
        }
        #ws-stickypad-panel .ws-sticky-icon-btn.ws-sp-star-active {
            background: rgba(245, 210, 210, 0.38);
            color: #df8596;
        }
        .ws-sp-body {
            flex: 1 1 auto;
            min-height: 0;
            display: grid;
            grid-template-columns: minmax(150px, 215px) 1fr;
            background: #ffffff;
        }
        @media (max-width: 600px) {
            .ws-sp-body { grid-template-columns: 145px 1fr; }
        }
        .ws-sp-sidebar {
            display: flex;
            flex-direction: column;
            min-height: 0;
            border-right: 1px solid #eceae4;
            background: #f7f6f2;
        }
        .ws-sp-side-actions {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 4px;
            padding: 8px 10px;
            border-bottom: 1px solid #eceae4;
            color: #78756c;
        }
        .ws-sp-new {
            border: 1px solid #e2dfd7 !important;
            background: #ffffff !important;
            color: #37352f !important;
            border-radius: 999px !important;
            padding: 3px 9px !important;
            font-size: 11.5px !important;
            font-weight: 600 !important;
            cursor: pointer;
            box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
        }
        .ws-sp-new:hover {
            background: #fef9e7 !important;
            border-color: #e6d28a !important;
        }
        .ws-sp-list {
            flex: 1 1 auto;
            min-height: 0;
            overflow-y: auto;
            padding: 6px;
            display: flex;
            flex-direction: column;
            gap: 3px;
        }
        .ws-sp-item {
            display: flex;
            align-items: center;
            gap: 4px;
            padding: 6px 7px;
            border-radius: 8px;
            cursor: pointer;
            border: 1px solid transparent;
            font-size: 12.5px;
            color: #37352f;
            user-select: none;
            touch-action: manipulation;
        }
        .ws-sp-item[data-depth="1"] { padding-left: 17px; }
        .ws-sp-item[data-depth="2"] { padding-left: 29px; }
        .ws-sp-item[data-depth="3"] { padding-left: 41px; }
        .ws-sp-item[data-depth="4"] { padding-left: 53px; }
        .ws-sp-item:hover { background: #efede7; }
        .ws-sp-item.ws-sp-highlighted {
            font-weight: 700;
            background: rgba(245, 210, 210, 0.28);
            border-color: rgba(232, 184, 190, 0.5);
            box-shadow: inset 3px 0 0 #ecb6be;
            color: #4a2a30;
        }
        .ws-sp-item.ws-sp-highlighted:hover {
            background: rgba(245, 210, 210, 0.42);
        }
        .ws-sp-item.active {
            background: #fef6d8;
            border-color: #ecd78c;
            font-weight: 600;
            color: #2f2d28;
        }
        .ws-sp-item.active.ws-sp-highlighted {
            background: rgba(245, 210, 210, 0.58);
            border-color: #e8b8be;
            box-shadow: inset 3px 0 0 #e39aa6;
            font-weight: 700;
            color: #451b23;
        }
        .ws-sp-hl-badge {
            font-size: 10px;
            color: #df8596;
            flex: 0 0 auto;
        }
        .ws-sp-item.is-dragging { opacity: 0.45; }
        .ws-sp-item.drag-over { border-top: 2px solid #d4a72c; }
        .ws-sp-item.drag-over-bottom { border-bottom: 2px solid #d4a72c; }
        .ws-sp-drag {
            opacity: 0.45; cursor: grab; font-size: 11px; flex: 0 0 auto; color: #78756c;
            padding: 4px 3px; touch-action: none; user-select: none; -webkit-user-select: none;
        }
        .ws-sp-drag:active { cursor: grabbing; opacity: 0.85; }
        .ws-sp-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .ws-sp-rename-input {
            flex: 1 1 auto; min-width: 0; font-size: 12px; padding: 2px 5px; border-radius: 5px;
            border: 1px solid #d9c579; background: #ffffff; color: #2f2d28; outline: none;
        }
        .ws-sp-item-btns { display: flex; align-items: center; gap: 2px; opacity: 0.55; flex: 0 0 auto; }
        .ws-sp-item:hover .ws-sp-item-btns, .ws-sp-item.active .ws-sp-item-btns { opacity: 0.95; }
        .ws-sp-mini-btn {
            border: none; background: transparent; color: #66635a; cursor: pointer;
            padding: 2px 4px; font-size: 10px; border-radius: 4px;
        }
        .ws-sp-mini-btn:hover { background: rgba(0, 0, 0, 0.07); color: #2f2d28; }
        .ws-sp-editor-pane {
            display: flex; flex-direction: column; min-width: 0; min-height: 0;
            padding: 10px 14px 12px; gap: 8px; background: #ffffff;
        }
        #ws-stickypad-panel .ws-sp-title-row {
            display: flex; align-items: center; gap: 6px;
            border-bottom: 1px solid #f0eee8;
            flex: 0 0 auto;
        }
        #ws-stickypad-panel .ws-sp-editor-title {
            flex: 1 1 auto; min-width: 0; font-size: 15.5px; font-weight: 700; padding: 4px 2px 7px;
            box-sizing: border-box; border: none !important;
            border-radius: 0 !important; box-shadow: none !important;
            background: transparent !important; background-color: transparent !important;
            color: #2f2d28 !important; outline: none !important;
        }
        #ws-stickypad-panel .ws-sp-toolbar-toggle {
            border: none; background: transparent; color: #78756c;
            width: 24px; height: 24px; border-radius: 6px; cursor: pointer;
            display: inline-flex; align-items: center; justify-content: center;
            font-size: 11px; flex: 0 0 auto; padding: 0;
            transition: background-color 120ms ease, color 120ms ease;
        }
        #ws-stickypad-panel .ws-sp-toolbar-toggle:hover {
            background: #efede7; color: #2f2d28;
        }
        #ws-stickypad-panel .ws-sp-toolbar-toggle i {
            transition: transform 150ms ease;
        }
        #ws-stickypad-panel .ws-sp-toolbar-toggle.is-collapsed i {
            transform: rotate(-90deg);
        }
        #ws-stickypad-panel .ws-sp-editor-title::placeholder { color: #b5b1a7; font-weight: 500; }
        #ws-stickypad-panel .ws-sp-textarea,
        #ws-stickypad-panel .ws-sp-preview {
            flex: 1 1 auto; min-height: 0; width: 100%; box-sizing: border-box;
            font-size: 13.5px; line-height: 1.65; padding: 4px 2px;
            border: none !important; border-radius: 0 !important; box-shadow: none !important;
            background: transparent !important; background-color: transparent !important;
            color: #37352f !important; outline: none !important;
        }
        #ws-stickypad-panel .ws-sp-textarea { resize: none; }
        #ws-stickypad-panel .ws-sp-textarea::placeholder { color: #b5b1a7; }
        #ws-stickypad-panel .ws-sp-preview {
            display: none; overflow-y: auto; white-space: normal; word-break: break-word;
            padding: 4px 2px; border-radius: 0 !important;
            border: none !important; background: transparent !important;
        }
        #ws-stickypad-panel .ws-sp-toolbar {
            display: flex; align-items: center; gap: 4px;
            padding: 2px 0 4px; border-bottom: 1px solid #f0eee8;
            flex: 0 0 auto;
        }
        #ws-stickypad-panel .ws-sp-toolbar.is-collapsed {
            display: none;
        }
        #ws-stickypad-panel .ws-sp-tool-btn.ws-sp-tool-active {
            background: #fef6d8; color: #8f6b00; border-color: #ecd78c;
        }
        #ws-stickypad-panel .ws-sp-tool-btn {
            border: 1px solid transparent; background: transparent; color: #66635a;
            cursor: pointer; height: 24px; min-width: 26px; padding: 0 6px;
            border-radius: 6px; font-size: 11px; display: inline-flex;
            align-items: center; justify-content: center; gap: 3px;
            transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
        }
        #ws-stickypad-panel .ws-sp-tool-btn:hover {
            background: #efede7; color: #2f2d28; border-color: #e2dfd7;
        }
        #ws-stickypad-panel .ws-sp-tool-sep {
            width: 1px; height: 14px; background: #e6e3da; margin: 0 2px;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-h1 {
            font-size: 1.32em; font-weight: 800; margin: 0.45em 0 0.25em; line-height: 1.35; color: #23211d;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-h2 {
            font-size: 1.15em; font-weight: 700; margin: 0.4em 0 0.2em; line-height: 1.35; color: #2c2a25;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-h3 {
            font-size: 1.03em; font-weight: 700; margin: 0.35em 0 0.15em; line-height: 1.35; color: #37352f;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-p {
            margin: 0.08em 0;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-blank {
            height: 0.65em;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-li {
            display: flex; align-items: flex-start; gap: 6px; margin: 0.12em 0;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-bullet {
            flex: 0 0 auto; color: #78756c; font-weight: 700; line-height: 1.65;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-li-body {
            flex: 1 1 auto; min-width: 0;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-check {
            display: flex; align-items: flex-start; gap: 7px; margin: 0.14em 0;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-checkbox {
            flex: 0 0 auto; margin: 4px 0 0; cursor: pointer; accent-color: #d4a72c;
            width: 14px; height: 14px;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-check-body {
            flex: 1 1 auto; min-width: 0;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-md-check-body.is-done {
            text-decoration: line-through; opacity: 0.55;
        }
        #ws-stickypad-panel .ws-sp-findbar {
            display: none; align-items: center; gap: 6px;
            padding: 4px 8px; border-radius: 8px;
            background: #f7f6f2; border: 1px solid #e4e1d8;
            flex: 0 0 auto; font-size: 12px; color: #5a574f;
        }
        #ws-stickypad-panel .ws-sp-findbar.is-open {
            display: flex;
        }
        #ws-stickypad-panel .ws-sp-find-input {
            flex: 1 1 auto; min-width: 0; border: none !important;
            background: transparent !important; box-shadow: none !important;
            outline: none !important; font-size: 12px !important;
            color: #2f2d28 !important; padding: 2px 0 !important; margin: 0 !important;
        }
        #ws-stickypad-panel .ws-sp-find-count {
            font-size: 10.5px; opacity: 0.72; white-space: nowrap;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        }
        #ws-stickypad-panel .ws-sp-find-nav,
        #ws-stickypad-panel .ws-sp-find-close {
            border: none; background: transparent; color: #5a574f;
            width: 22px; height: 22px; border-radius: 5px; cursor: pointer;
            display: inline-flex; align-items: center; justify-content: center;
            font-size: 10.5px; padding: 0;
        }
        #ws-stickypad-panel .ws-sp-find-nav:hover,
        #ws-stickypad-panel .ws-sp-find-close:hover {
            background: #eae7df; color: #2f2d28;
        }
        #ws-stickypad-panel .ws-sp-preview mark.ws-sp-find-hit {
            background: #fef08a; color: #2f2d28; border-radius: 3px; padding: 0 1px;
        }
        #ws-stickypad-panel .ws-sp-preview mark.ws-sp-find-hit.is-current {
            background: #fbbf24; box-shadow: 0 0 0 1px #d97706;
        }
        #ws-stickypad-panel .ws-sp-statusbar {
            display: flex; align-items: center; justify-content: flex-end;
            padding: 3px 2px 0; border-top: 1px solid #f0eee8;
            flex: 0 0 auto;
        }
        #ws-stickypad-panel .ws-sp-stats {
            font-size: 10.5px; color: #8c887e;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            user-select: none;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-sticky-inline-code {
            background: #f1efe9; border: 1px solid #e4e1d8; border-radius: 5px;
            padding: 1px 5px; font-size: 0.88em;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-sticky-codeblock {
            position: relative; background: #f6f4ee; border: 1px solid #e4e1d8;
            border-radius: 10px; margin: 0.55em 0; padding: 10px 38px 10px 12px;
            overflow-x: auto; box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.02);
        }
        #ws-stickypad-panel .ws-sp-preview .ws-sticky-codeblock pre {
            margin: 0; background: transparent; border: none; padding: 0;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-sticky-codeblock code {
            background: transparent; padding: 0; white-space: pre-wrap; word-break: break-word;
            font-size: 0.88em; line-height: 1.55;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            color: #2f2d28;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-sticky-code-copy {
            position: absolute; top: 6px; right: 6px; background: rgba(0, 0, 0, 0.06); border: none;
            border-radius: 6px; width: 24px; height: 24px; cursor: pointer; color: #5a574f;
            display: inline-flex; align-items: center; justify-content: center; font-size: 11px; padding: 0;
        }
        #ws-stickypad-panel .ws-sp-preview .ws-sticky-code-copy:hover {
            background: rgba(0, 0, 0, 0.14); color: #2f2d28;
        }
    `;
    document.head.appendChild(style);
}

function attachEdgeResizers(panel, onSaved) {
    let activeResize = null;
    const createResizer = (dir, css, cursor) => {
        const el = document.createElement('div');
        el.className = `ws-sticky-resizer ws-sticky-resizer-${dir}`;
        el.style.cssText = `position:absolute;z-index:10;background:transparent;cursor:${cursor};touch-action:none;${css}`;
        el.addEventListener('pointerdown', e => {
            e.stopPropagation();
            e.preventDefault();
            try { el.setPointerCapture(e.pointerId); } catch {}
            const rect = panel.getBoundingClientRect();
            activeResize = {
                dir, sx: e.clientX, sy: e.clientY,
                initLeft: rect.left, initTop: rect.top,
                initW: panel.offsetWidth, initH: panel.offsetHeight,
            };
        });
        el.addEventListener('pointermove', e => {
            if (!activeResize || activeResize.dir !== dir) return;
            const dx = e.clientX - activeResize.sx;
            const dy = e.clientY - activeResize.sy;
            let newW = activeResize.initW;
            let newH = activeResize.initH;
            const effMinW = Math.min(SP_MIN_W, activeResize.initW, Math.max(220, window.innerWidth - EDGE_MARGIN * 2));
            const effMinH = Math.min(SP_MIN_H, activeResize.initH, Math.max(180, window.innerHeight - EDGE_MARGIN * 2));
            if (dir.includes('r')) {
                const maxW = Math.max(effMinW, window.innerWidth - activeResize.initLeft - EDGE_MARGIN);
                newW = Math.min(Math.max(activeResize.initW + dx, effMinW), maxW);
            }
            if (dir.includes('b')) {
                const maxH = Math.max(effMinH, window.innerHeight - activeResize.initTop - EDGE_MARGIN);
                newH = Math.min(Math.max(activeResize.initH + dy, effMinH), maxH);
            }
            if (dir.includes('l')) {
                const maxDelta = Math.max(0, activeResize.initW - effMinW);
                const minDelta = Math.min(0, -(activeResize.initLeft - EDGE_MARGIN));
                const actualDx = Math.min(Math.max(dx, minDelta), maxDelta);
                newW = activeResize.initW - actualDx;
                panel.style.left = `${activeResize.initLeft + actualDx}px`;
            }
            panel.style.width = `${newW}px`;
            panel.style.height = `${newH}px`;
        });
        const onEnd = () => {
            if (!activeResize || activeResize.dir !== dir) return;
            activeResize = null;
            onSaved();
        };
        el.addEventListener('pointerup', onEnd);
        el.addEventListener('pointercancel', onEnd);
        panel.appendChild(el);
    };
    createResizer('r', 'right:0;top:42px;bottom:14px;width:6px;', 'ew-resize');
    createResizer('b', 'left:10px;right:10px;bottom:0;height:8px;', 'ns-resize');
    createResizer('l', 'left:0;top:42px;bottom:10px;width:8px;', 'ew-resize');
    createResizer('rb', 'right:0;bottom:0;width:14px;height:14px;', 'nwse-resize');
    createResizer('lb', 'left:0;bottom:0;width:14px;height:14px;', 'nesw-resize');
}

function closeStickypadPanel() {
    if (!_padPanel) return;
    if (_padSaveTimer) {
        clearTimeout(_padSaveTimer);
        _padSaveTimer = null;
        void saveSpToServer();
    }
    saveSpUi(_padPanel);
    _padPanel.remove();
    _padPanel = null;
}

async function openStickypadPanel() {
    if (_padPanel && _padPanel.isConnected) {
        closeStickypadPanel();
        return;
    }
    injectStickypadCSS();
    const data = await loadSpFromServer();
    const ui = loadSpUi();

    const panel = document.createElement('div');
    panel.id = 'ws-stickypad-panel';
    const initW = Number.isFinite(ui.width) && ui.width >= SP_MIN_W ? ui.width : SP_DEFAULT_W;
    const initH = Number.isFinite(ui.height) && ui.height >= SP_MIN_H ? ui.height : SP_DEFAULT_H;
    const g = getSafeCenteredGeometry(initW, initH);
    panel.style.left = `${g.left}px`;
    panel.style.top = `${g.top}px`;
    panel.style.width = `${g.width}px`;
    panel.style.height = `${g.height}px`;

    panel.innerHTML = `
        <div class="ws-sp-header">
            <div class="ws-sp-header-left">
                <i class="fa-solid fa-note-sticky" style="color:#d4a72c;"></i>
                <span>StickyPad</span>
            </div>
            <div class="ws-sp-header-right"></div>
        </div>
        <div class="ws-sp-body">
            <div class="ws-sp-sidebar">
                <div class="ws-sp-side-actions">
                    <span style="font-size:11px;font-weight:600;">메모 목록</span>
                    <button type="button" class="ws-sp-new"><i class="fa-solid fa-plus"></i> 새 메모</button>
                </div>
                <div class="ws-sp-list"></div>
            </div>
            <div class="ws-sp-editor-pane">
                <div class="ws-sp-title-row">
                    <input type="text" class="ws-sp-editor-title" placeholder="제목 (비워두면 첫 문장 자동 사용)" />
                    <button type="button" class="ws-sp-toolbar-toggle" title="도구 줄 접기/펼치기"><i class="fa-solid fa-chevron-down"></i></button>
                </div>
                <div class="ws-sp-toolbar">
                    <button type="button" class="ws-sp-tool-btn" data-tool="bullet" title="말머리(- ) 토글"><i class="fa-solid fa-list-ul"></i></button>
                    <button type="button" class="ws-sp-tool-btn" data-tool="indent" title="들여쓰기 (2칸)"><i class="fa-solid fa-indent"></i></button>
                    <button type="button" class="ws-sp-tool-btn" data-tool="outdent" title="내어쓰기 (2칸)"><i class="fa-solid fa-outdent"></i></button>
                    <button type="button" class="ws-sp-tool-btn" data-tool="check" title="체크리스트(- [ ]) 토글"><i class="fa-regular fa-square-check"></i></button>
                    <span class="ws-sp-tool-sep"></span>
                    <button type="button" class="ws-sp-tool-btn" data-tool="codeblock" title="코드블럭(\`\`\`) 삽입"><code>\`\`\`</code></button>
                    <span class="ws-sp-tool-sep"></span>
                    <button type="button" class="ws-sp-tool-btn" data-tool="copy" title="현재 메모 전체 복사"><i class="fa-regular fa-copy"></i></button>
                    <button type="button" class="ws-sp-tool-btn" data-tool="find" title="메모 내 검색"><i class="fa-solid fa-magnifying-glass"></i></button>
                </div>
                <div class="ws-sp-findbar">
                    <i class="fa-solid fa-magnifying-glass"></i>
                    <input type="search" class="ws-sp-find-input" placeholder="현재 메모 내 검색..." autocomplete="off" />
                    <span class="ws-sp-find-count"></span>
                    <button type="button" class="ws-sp-find-nav" data-dir="-1" title="이전"><i class="fa-solid fa-chevron-up"></i></button>
                    <button type="button" class="ws-sp-find-nav" data-dir="1" title="다음"><i class="fa-solid fa-chevron-down"></i></button>
                    <button type="button" class="ws-sp-find-close" title="닫기"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <textarea class="ws-sp-textarea" placeholder="메모나 수정 요청 사항을 작성하세요..."></textarea>
                <div class="ws-sp-preview ws-sticky-preview"></div>
                <div class="ws-sp-statusbar"><span class="ws-sp-stats">0자</span></div>
            </div>
        </div>
    `;

    ['pointerdown', 'mousedown', 'click', 'touchstart'].forEach(ev => {
        panel.addEventListener(ev, e => e.stopPropagation());
    });
    panel.addEventListener('pointerdown', () => raiseToTop(panel));

    const headerEl = panel.querySelector('.ws-sp-header');
    const headerRight = panel.querySelector('.ws-sp-header-right');
    const listEl = panel.querySelector('.ws-sp-list');
    const titleInput = panel.querySelector('.ws-sp-editor-title');
    const toolbarToggleBtn = panel.querySelector('.ws-sp-toolbar-toggle');
    const toolbarEl = panel.querySelector('.ws-sp-toolbar');
    const findToolBtn = toolbarEl?.querySelector('[data-tool="find"]');
    const findbarEl = panel.querySelector('.ws-sp-findbar');
    const findInput = panel.querySelector('.ws-sp-find-input');
    const findCountEl = panel.querySelector('.ws-sp-find-count');
    const statsEl = panel.querySelector('.ws-sp-stats');
    const textarea = panel.querySelector('.ws-sp-textarea');
    const preview = panel.querySelector('.ws-sp-preview');

    const starBtn = buildIconBtn('fa-regular fa-star', '강조(핑크) 표시 토글');
    const previewBtn = buildIconBtn('fa-solid fa-code', '코드 보기');
    const saveBtn = buildIconBtn('fa-solid fa-floppy-disk', '즉시 저장');
    const closeBtn = buildIconBtn('fa-solid fa-xmark', '닫기');
    closeBtn.classList.add('ws-sp-close-btn');
    headerRight.append(starBtn, previewBtn, saveBtn, closeBtn);

    const startCollapsed = Boolean(ui.toolbarCollapsed);
    if (startCollapsed) {
        toolbarEl?.classList.add('is-collapsed');
        toolbarToggleBtn?.classList.add('is-collapsed');
    }

    toolbarToggleBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        const collapsed = toolbarEl?.classList.toggle('is-collapsed');
        toolbarToggleBtn.classList.toggle('is-collapsed', Boolean(collapsed));
        saveSpUi(panel);
    });

    let isPreview = false;
    let savedScrollTop = 0;
    let findMatches = [];
    let findIndex = -1;

    const updateStats = (text) => {
        if (!statsEl) return;
        statsEl.textContent = `${String(text ?? '').length.toLocaleString()}자`;
    };

    const clearPreviewHighlights = () => {
        preview.querySelectorAll('mark.ws-sp-find-hit').forEach(mark => {
            const parent = mark.parentNode;
            if (!parent) return;
            parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
            parent.normalize();
        });
    };

    const highlightPreviewMatches = (query) => {
        clearPreviewHighlights();
        const hits = [];
        if (!query) return hits;
        const qLower = query.toLowerCase();
        const walker = document.createTreeWalker(preview, NodeFilter.SHOW_TEXT, {
            acceptNode: (node) => {
                if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
                if (node.parentElement?.closest('button')) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            },
        });
        const nodes = [];
        let n;
        while ((n = walker.nextNode())) nodes.push(n);
        for (const textNode of nodes) {
            const val = textNode.nodeValue;
            const vLower = val.toLowerCase();
            let pos = 0;
            let idx = vLower.indexOf(qLower, pos);
            if (idx === -1) continue;
            const frag = document.createDocumentFragment();
            while (idx !== -1) {
                if (idx > pos) frag.appendChild(document.createTextNode(val.slice(pos, idx)));
                const mark = document.createElement('mark');
                mark.className = 'ws-sp-find-hit';
                mark.textContent = val.slice(idx, idx + query.length);
                frag.appendChild(mark);
                hits.push(mark);
                pos = idx + query.length;
                idx = vLower.indexOf(qLower, pos);
            }
            if (pos < val.length) frag.appendChild(document.createTextNode(val.slice(pos)));
            textNode.parentNode?.replaceChild(frag, textNode);
        }
        return hits;
    };

    const applyFindSelection = (shouldScroll = true) => {
        const q = findInput?.value || '';
        if (!q || findMatches.length === 0) {
            if (findCountEl) findCountEl.textContent = q ? '0/0' : '';
            return;
        }
        findIndex = ((findIndex % findMatches.length) + findMatches.length) % findMatches.length;
        if (findCountEl) findCountEl.textContent = `${findIndex + 1}/${findMatches.length}`;
        if (isPreview) {
            findMatches.forEach((m, i) => m.classList.toggle('is-current', i === findIndex));
            if (shouldScroll) {
                findMatches[findIndex]?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
            }
        } else if (shouldScroll) {
            const start = findMatches[findIndex];
            const end = start + q.length;
            try {
                textarea.focus();
                textarea.setSelectionRange(start, end);
                const before = textarea.value.slice(0, start);
                const lineNum = before.split('\n').length;
                const lineHeight = 22;
                textarea.scrollTop = Math.max(0, (lineNum - 4) * lineHeight);
            } catch {}
        }
    };

    const runFind = (shouldScroll = false) => {
        const q = findInput?.value || '';
        findMatches = [];
        findIndex = -1;
        if (!q) {
            if (isPreview) clearPreviewHighlights();
            if (findCountEl) findCountEl.textContent = '';
            return;
        }
        if (isPreview) {
            findMatches = highlightPreviewMatches(q);
        } else {
            const vLower = textarea.value.toLowerCase();
            const qLower = q.toLowerCase();
            let pos = 0;
            while (pos <= vLower.length - qLower.length) {
                const idx = vLower.indexOf(qLower, pos);
                if (idx === -1) break;
                findMatches.push(idx);
                pos = idx + Math.max(1, qLower.length);
            }
        }
        if (findMatches.length > 0) {
            findIndex = 0;
            applyFindSelection(shouldScroll);
        } else if (findCountEl) {
            findCountEl.textContent = '0/0';
        }
    };

    const setFindOpen = (open) => {
        if (!findbarEl) return;
        findbarEl.classList.toggle('is-open', open);
        findToolBtn?.classList.toggle('ws-sp-tool-active', open);
        if (open) {
            requestAnimationFrame(() => {
                findInput?.focus();
                if (findInput?.value) runFind(false);
            });
        } else {
            if (isPreview) clearPreviewHighlights();
            findMatches = [];
            findIndex = -1;
            if (findCountEl) findCountEl.textContent = '';
        }
    };

    findInput?.addEventListener('input', () => runFind(false));
    findInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (findMatches.length === 0) runFind(true);
            else {
                findIndex += e.shiftKey ? -1 : 1;
                applyFindSelection(true);
            }
        } else if (e.key === 'Escape') {
            e.stopPropagation();
            setFindOpen(false);
        }
    });
    findbarEl?.querySelectorAll('.ws-sp-find-nav').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (findMatches.length === 0) { runFind(true); return; }
            findIndex += Number(btn.dataset.dir) || 1;
            applyFindSelection(true);
        });
    });
    findbarEl?.querySelector('.ws-sp-find-close')?.addEventListener('click', (e) => {
        e.stopPropagation();
        setFindOpen(false);
    });

    preview.addEventListener('click', e => {
        const btn = e.target.closest('.ws-sticky-code-copy');
        if (!btn) return;
        copyCodeToClipboard(decodeURIComponent(btn.dataset.code || ''));
    });
    preview.addEventListener('change', e => {
        const cb = e.target.closest('.ws-md-checkbox');
        if (!cb) return;
        const note = getActiveNote();
        const lineIdx = Number(cb.dataset.line);
        const nextText = toggleChecklistLine(textarea.value, lineIdx, cb.checked);
        if (nextText === textarea.value) return;
        const prevScroll = preview.scrollTop;
        textarea.value = nextText;
        if (note) {
            note.content = nextText;
            note.updatedAt = Date.now();
        }
        preview.innerHTML = renderStickyMarkdown(nextText);
        if (findbarEl?.classList.contains('is-open') && findInput?.value) {
            runFind(false);
        }
        preview.scrollTop = prevScroll;
        updateStats(nextText);
        scheduleSpSave();
    });
    previewBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        isPreview = !isPreview;
        previewBtn.classList.toggle('ws-sticky-icon-active', isPreview);
        if (isPreview) {
            savedScrollTop = textarea.scrollTop;
            preview.innerHTML = renderStickyMarkdown(textarea.value);
            textarea.style.display = 'none';
            preview.style.display = 'block';
            previewBtn.title = '편집으로 돌아가기';
        } else {
            clearPreviewHighlights();
            preview.style.display = 'none';
            textarea.style.display = '';
            previewBtn.title = '코드 보기';
            requestAnimationFrame(() => { textarea.scrollTop = savedScrollTop; });
        }
        if (findbarEl?.classList.contains('is-open') && findInput?.value) {
            runFind(false);
        }
    });
    saveBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (_padSaveTimer) { clearTimeout(_padSaveTimer); _padSaveTimer = null; }
        void saveSpToServer();
        toastr.info('저장했습니다.', '', { timeOut: 1500 });
    });
    closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeStickypadPanel();
    });

    document.body.appendChild(panel);
    _padPanel = panel;
    raiseToTop(panel);
    panel.style.zIndex = '20000';
    makeDraggable(panel, headerEl);
    headerEl.addEventListener('pointerup', () => saveSpUi(panel));
    attachEdgeResizers(panel, () => saveSpUi(panel));

    const getActiveNote = () => data.notes.find(n => n.id === data.activeId) || data.notes[0];
    let activeDrag = null;
    let lastTapId = '';
    let lastTapTs = 0;

    const normalizeSmartQuotesInput = (el) => {
        if (!el || typeof el.value !== 'string') return false;
        if (!/[\u2018\u2019\u201C\u201D]/.test(el.value)) return false;
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const normalized = el.value
            .replace(/[\u2018\u2019]/g, "'")
            .replace(/[\u201C\u201D]/g, '"');
        if (normalized === el.value) return false;
        el.value = normalized;
        if (typeof start === 'number' && typeof end === 'number') {
            try { el.setSelectionRange(start, end); } catch {}
        }
        return true;
    };

    const clearDragMarkers = () => {
        listEl.querySelectorAll('.ws-sp-item').forEach(el => {
            el.classList.remove('is-dragging', 'drag-over', 'drag-over-bottom');
        });
    };

    const syncStarBtn = () => {
        const active = getActiveNote();
        const isHl = Boolean(active?.highlighted);
        starBtn.classList.toggle('ws-sp-star-active', isHl);
        const icon = starBtn.querySelector('i');
        if (icon) {
            icon.classList.toggle('fa-solid', isHl);
            icon.classList.toggle('fa-regular', !isHl);
        }
        starBtn.title = isHl ? '강조(핑크) 표시 해제' : '강조(핑크) 표시';
    };

    const syncEditor = () => {
        const note = getActiveNote();
        if (!note) return;
        titleInput.value = note.title || '';
        titleInput.placeholder = `자동 제목: ${deriveSpTitle(note.content)}`;
        textarea.value = note.content || '';
        if (isPreview) preview.innerHTML = renderStickyMarkdown(textarea.value);
        if (findbarEl?.classList.contains('is-open') && findInput?.value) {
            runFind(false);
        }
        updateStats(textarea.value);
        syncStarBtn();
    };

    starBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const note = getActiveNote();
        if (!note) return;
        if (note.highlighted) {
            delete note.highlighted;
        } else {
            note.highlighted = true;
        }
        note.updatedAt = Date.now();
        syncStarBtn();
        renderList();
        scheduleSpSave();
    });

    const renderList = () => {
        listEl.innerHTML = '';
        for (const note of data.notes) {
            const item = document.createElement('div');
            const isHighlighted = Boolean(note.highlighted);
            item.className = `ws-sp-item${note.id === data.activeId ? ' active' : ''}${isHighlighted ? ' ws-sp-highlighted' : ''}`;
            item.dataset.id = note.id;
            item.dataset.depth = String(note.depth || 0);

            const displayTitle = note.title.trim() || deriveSpTitle(note.content);
            const dragHandle = document.createElement('i');
            dragHandle.className = 'fa-solid fa-grip-vertical ws-sp-drag';
            dragHandle.title = '드래그하여 순서 이동';

            const titleSpan = document.createElement('span');
            titleSpan.className = 'ws-sp-title';
            titleSpan.textContent = displayTitle;
            titleSpan.title = `${displayTitle} (더블클릭/더블탭: 강조 표시 토글)`;

            const btns = document.createElement('span');
            btns.className = 'ws-sp-item-btns';

            const outdentBtn = document.createElement('button');
            outdentBtn.type = 'button';
            outdentBtn.className = 'ws-sp-mini-btn';
            outdentBtn.title = '내어쓰기';
            outdentBtn.innerHTML = '<i class="fa-solid fa-outdent"></i>';
            outdentBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                note.depth = Math.max(0, (note.depth || 0) - 1);
                note.updatedAt = Date.now();
                renderList();
                scheduleSpSave();
            });

            const indentBtn = document.createElement('button');
            indentBtn.type = 'button';
            indentBtn.className = 'ws-sp-mini-btn';
            indentBtn.title = '들여쓰기';
            indentBtn.innerHTML = '<i class="fa-solid fa-indent"></i>';
            indentBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                note.depth = Math.min(SP_MAX_DEPTH, (note.depth || 0) + 1);
                note.updatedAt = Date.now();
                renderList();
                scheduleSpSave();
            });

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'ws-sp-mini-btn';
            delBtn.title = '메모 삭제';
            delBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
            delBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const Popup = SillyTavern.getContext?.()?.Popup;
                const escTitle = displayTitle.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                const ok = Popup?.show?.confirm
                    ? await Popup.show.confirm('메모 삭제', `<b>${escTitle}</b> 메모를 삭제할까요?`)
                    : window.confirm(`'${displayTitle}' 메모를 삭제할까요?`);
                if (!ok) return;
                if (data.notes.length <= 1) {
                    note.title = ''; note.content = ''; note.depth = 0; delete note.highlighted; note.updatedAt = Date.now();
                } else {
                    const idx = data.notes.findIndex(n => n.id === note.id);
                    data.notes.splice(idx, 1);
                    if (data.activeId === note.id) {
                        data.activeId = data.notes[Math.max(0, idx - 1)].id;
                    }
                }
                renderList();
                syncEditor();
                scheduleSpSave();
            });

            btns.append(outdentBtn, indentBtn, delBtn);
            if (isHighlighted) {
                const hlBadge = document.createElement('i');
                hlBadge.className = 'fa-solid fa-star ws-sp-hl-badge';
                hlBadge.title = '강조 표시됨';
                item.append(dragHandle, hlBadge, titleSpan, btns);
            } else {
                item.append(dragHandle, titleSpan, btns);
            }

            const toggleHighlight = () => {
                if (note.highlighted) {
                    delete note.highlighted;
                } else {
                    note.highlighted = true;
                }
                note.updatedAt = Date.now();
                syncStarBtn();
                renderList();
                scheduleSpSave();
            };

            item.addEventListener('click', (e) => {
                if (e.target.closest('.ws-sp-mini-btn, .ws-sp-drag')) return;
                const now = Date.now();
                if (lastTapId === note.id && (now - lastTapTs) < 450) {
                    lastTapId = ''; lastTapTs = 0;
                    toggleHighlight();
                    return;
                }
                lastTapId = note.id; lastTapTs = now;
                if (data.activeId !== note.id) {
                    data.activeId = note.id;
                    listEl.querySelectorAll('.ws-sp-item.active').forEach(el => el.classList.remove('active'));
                    item.classList.add('active');
                    syncEditor();
                    scheduleSpSave();
                }
            });

            dragHandle.addEventListener('pointerdown', (e) => {
                if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
                e.stopPropagation();
                e.preventDefault();
                try { dragHandle.setPointerCapture(e.pointerId); } catch {}
                activeDrag = {
                    pointerId: e.pointerId,
                    srcId: note.id,
                    targetId: null,
                    insertAfter: false,
                };
                item.classList.add('is-dragging');
            });

            dragHandle.addEventListener('pointermove', (e) => {
                if (!activeDrag || activeDrag.pointerId !== e.pointerId) return;
                e.preventDefault();
                clearDragMarkers();
                item.classList.add('is-dragging');
                const items = [...listEl.querySelectorAll('.ws-sp-item')];
                let hit = null;
                let after = false;
                for (const candidate of items) {
                    const rect = candidate.getBoundingClientRect();
                    if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
                        hit = candidate;
                        after = e.clientY > rect.top + rect.height / 2;
                        break;
                    }
                }
                if (!hit && items.length > 0) {
                    const firstRect = items[0].getBoundingClientRect();
                    const lastRect = items[items.length - 1].getBoundingClientRect();
                    if (e.clientY < firstRect.top) {
                        hit = items[0];
                        after = false;
                    } else if (e.clientY > lastRect.bottom) {
                        hit = items[items.length - 1];
                        after = true;
                    }
                }
                if (hit && hit.dataset.id !== activeDrag.srcId) {
                    activeDrag.targetId = hit.dataset.id;
                    activeDrag.insertAfter = after;
                    hit.classList.add(after ? 'drag-over-bottom' : 'drag-over');
                } else {
                    activeDrag.targetId = null;
                }
            });

            const finishDrag = (e, shouldCommit) => {
                if (!activeDrag || activeDrag.pointerId !== e.pointerId) return;
                const { srcId, targetId, insertAfter } = activeDrag;
                activeDrag = null;
                try {
                    if (dragHandle.hasPointerCapture(e.pointerId)) dragHandle.releasePointerCapture(e.pointerId);
                } catch {}
                clearDragMarkers();
                if (!shouldCommit || !targetId || targetId === srcId) return;
                const fromIdx = data.notes.findIndex(n => n.id === srcId);
                if (fromIdx < 0) return;
                const [moved] = data.notes.splice(fromIdx, 1);
                let toIdx = data.notes.findIndex(n => n.id === targetId);
                if (toIdx < 0) {
                    data.notes.splice(fromIdx, 0, moved);
                    return;
                }
                if (insertAfter) toIdx += 1;
                data.notes.splice(toIdx, 0, moved);
                renderList();
                scheduleSpSave();
            };

            dragHandle.addEventListener('pointerup', (e) => finishDrag(e, true));
            dragHandle.addEventListener('pointercancel', (e) => finishDrag(e, false));

            listEl.appendChild(item);
        }
    };

    panel.querySelector('.ws-sp-new').addEventListener('click', () => {
        const next = { id: genSpId(), title: '', content: '', depth: 0, updatedAt: Date.now() };
        data.notes.push(next);
        data.activeId = next.id;
        renderList();
        syncEditor();
        textarea.focus();
        scheduleSpSave();
    });

    const syncTitleInput = (isComposing = false) => {
        if (!isComposing) normalizeSmartQuotesInput(titleInput);
        const note = getActiveNote();
        if (!note) return;
        note.title = titleInput.value;
        note.updatedAt = Date.now();
        renderList();
        scheduleSpSave();
    };
    titleInput.addEventListener('input', (e) => syncTitleInput(e.isComposing));
    titleInput.addEventListener('compositionend', () => syncTitleInput(false));

    const syncTextareaInput = (isComposing = false) => {
        if (!isComposing) normalizeSmartQuotesInput(textarea);
        const note = getActiveNote();
        if (!note) return;
        note.content = textarea.value;
        note.updatedAt = Date.now();
        titleInput.placeholder = `자동 제목: ${deriveSpTitle(note.content)}`;
        if (!note.title.trim()) renderList();
        updateStats(textarea.value);
        scheduleSpSave();
    };
    const transformSelectedLines = (fn) => {
        const v = textarea.value;
        const start = textarea.selectionStart ?? 0;
        const end = textarea.selectionEnd ?? start;
        const lineStart = v.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
        let lineEnd = v.indexOf('\n', end);
        if (lineEnd === -1) lineEnd = v.length;
        const chunk = v.slice(lineStart, lineEnd);
        const lines = chunk.split('\n');
        const nextChunk = lines.map(fn).join('\n');
        textarea.value = v.slice(0, lineStart) + nextChunk + v.slice(lineEnd);
        textarea.focus();
        try {
            textarea.setSelectionRange(lineStart, lineStart + nextChunk.length);
        } catch {}
        syncTextareaInput(false);
    };
    toolbarEl?.addEventListener('click', (e) => {
        const btn = e.target.closest('.ws-sp-tool-btn');
        if (!btn) return;
        e.stopPropagation();
        const tool = btn.dataset.tool;
        if (tool === 'bullet') {
            transformSelectedLines((line) => {
                const m = line.match(/^(\s*)(-\s+)/);
                if (m) return m[1] + line.slice(m[0].length);
                const lead = (line.match(/^(\s*)/) || ['', ''])[1];
                return `${lead}- ${line.slice(lead.length)}`;
            });
        } else if (tool === 'check') {
            transformSelectedLines((line) => {
                const cm = line.match(/^(\s*)[-*]\s+\[[ xX]\]\s+/);
                if (cm) return cm[1] + line.slice(cm[0].length);
                const bm = line.match(/^(\s*)[-*]\s+/);
                if (bm) return `${bm[1]}- [ ] ${line.slice(bm[0].length)}`;
                const lead = (line.match(/^(\s*)/) || ['', ''])[1];
                return `${lead}- [ ] ${line.slice(lead.length)}`;
            });
        } else if (tool === 'indent') {
            transformSelectedLines((line) => `  ${line}`);
        } else if (tool === 'outdent') {
            transformSelectedLines((line) => line.replace(/^( {1,2}|\t)/, ''));
        } else if (tool === 'codeblock') {
            const v = textarea.value;
            const start = textarea.selectionStart ?? 0;
            const end = textarea.selectionEnd ?? start;
            const sel = v.slice(start, end);
            const insert = sel ? `\`\`\`\n${sel}\n\`\`\`` : '```\n\n```';
            textarea.value = v.slice(0, start) + insert + v.slice(end);
            textarea.focus();
            try {
                const cursor = sel ? start + insert.length : start + 4;
                textarea.setSelectionRange(cursor, cursor);
            } catch {}
            syncTextareaInput(false);
        } else if (tool === 'copy') {
            copyText(textarea.value, false).then((ok) => {
                if (ok) toastr.info('메모 전체를 복사했습니다.', '', { timeOut: 1500 });
                else toastr.warning('복사에 실패했습니다.', '', { timeOut: 2000 });
            });
        } else if (tool === 'find') {
            setFindOpen(!findbarEl?.classList.contains('is-open'));
        }
    });
    textarea.addEventListener('input', (e) => syncTextareaInput(e.isComposing));
    textarea.addEventListener('compositionend', () => syncTextareaInput(false));

    renderList();
    syncEditor();
}

export function initStickypad() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'stickypad',
        helpString: 'Toggle 2-column notepad (saved in user/files).',
        callback: async () => {
            await openStickypadPanel();
            return '';
        },
    }));
}

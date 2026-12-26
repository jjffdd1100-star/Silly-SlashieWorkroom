// ─── edit-settings.js ─────────────────────────────────────────────────────────
// /edit (/editmode) — Slashie 세부 설정 패널 (검색 옵션, 하이라이트/스티키/인덱스 색상, 선택 삭제).

import { SlashCommandParser } from '/scripts/slash-commands/SlashCommandParser.js';
import { SlashCommand } from '/scripts/slash-commands/SlashCommand.js';

import {
    wsSettings, saveWsSettings,
    applyWsHlColor, applyWsHlCurColor, applyWsQrBtnStyle,
    WS_DEFAULT_HL_POSITION_PERCENT, raiseToTop,
} from './state.js';
import { makeDraggable } from './panel-ui.js';
import { stickyData, applyStickyColor, persistStickyUI } from './sticky.js';
import { refreshEnhancedDeleteObserver } from './enhanced-delete.js';

// 왼쪽 사이드, /finds 첫 패널(createPanel 기본 위치)과 같은 y값에 고정으로 뜨는 패널
export function closeEditModePanel() {
    document.getElementById('ws-editmode-panel')?.remove();
}

export function openEditModePanel() {
    closeEditModePanel();
    const panel = document.createElement('div'); panel.id = 'ws-editmode-panel'; panel.className = 'popup ws-panel';
    panel.style.cssText = `position:fixed;left:14px;top:0;
        background:var(--ws-panel);color:var(--ws-text);
        border:1px solid var(--ws-border);border-radius:var(--ws-radius);
        box-shadow:0 4px 16px rgba(0,0,0,0.06),0 8px 32px rgba(0,0,0,0.04);
        display:flex;flex-direction:column;max-height:72vh;
        font-size:13px;font-family:inherit;width:160px;opacity:0;overflow:hidden;`;

    // 패널 내 클릭이 ST 드로어 바깥 클릭 닫힘을 유발하지 않도록 차단
    ['pointerdown', 'mousedown', 'click', 'touchstart'].forEach(evt => {
        panel.addEventListener(evt, e => e.stopPropagation());
    });
    panel.addEventListener('pointerdown', () => raiseToTop(panel));

    const header = document.createElement('div');
    header.style.cssText = 'position:relative;display:flex;align-items:center;gap:6px;padding:12px 10px 4px;cursor:grab;touch-action:none;min-height:26px;';

    const mkHeaderLine = () => {
        const s = document.createElement('span');
        s.style.cssText = 'flex:1;border-top:1px dotted var(--ws-border);opacity:0.55;';
        return s;
    };
    const titleText = document.createElement('span');
    titleText.textContent = '채팅 검색';
    titleText.style.cssText = 'font-size:10px;color:var(--ws-text2);opacity:0.6;letter-spacing:0.02em;white-space:nowrap;';

    const rightLine = mkHeaderLine();
    rightLine.style.marginRight = '16px';

    header.appendChild(mkHeaderLine());
    header.appendChild(titleText);
    header.appendChild(rightLine);

    const closeBtn = document.createElement('button'); closeBtn.textContent = '✕';
    closeBtn.style.cssText = `position:absolute;right:6px;top:8px;background:var(--ws-panel);border:none;color:var(--ws-text2);
        font-size:12px;font-family:inherit;cursor:pointer;width:20px;height:20px;z-index:2;
        display:flex;align-items:center;justify-content:center;border-radius:6px;padding:0;`;
    closeBtn.addEventListener('pointerenter', () => { closeBtn.style.background = 'rgba(0,0,0,0.05)'; });
    closeBtn.addEventListener('pointerleave', () => { closeBtn.style.background = 'var(--ws-panel)'; });
    closeBtn.addEventListener('pointerdown', e => e.stopPropagation());
    closeBtn.addEventListener('click', () => closeEditModePanel());
    header.appendChild(closeBtn);
    panel.appendChild(header);
    makeDraggable(panel, header);

    const body = document.createElement('div');
    body.style.cssText = 'display:flex;flex-direction:column;gap:12px;padding:2px 10px 14px;flex:1;min-height:0;overflow-y:auto;';
    panel.appendChild(body);

    function makeRow(labelText) {
        const lbl = document.createElement('label'); lbl.className = 'ws-label';
        lbl.style.whiteSpace = 'nowrap';
        const chk = document.createElement('input'); chk.type = 'checkbox'; chk.className = 'ws-check';
        lbl.appendChild(chk); lbl.appendChild(document.createTextNode(labelText));
        body.appendChild(lbl); return chk;
    }

    function makeSectionDivider(label) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:6px;margin:4px 0 0;';
        const mkLine = () => { const s = document.createElement('span'); s.style.cssText = 'flex:1;border-top:1px dotted var(--ws-border);opacity:0.55;'; return s; };
        const lbl = document.createElement('span');
        lbl.style.cssText = 'font-size:10px;color:var(--ws-text2);opacity:0.6;letter-spacing:0.02em;white-space:nowrap;';
        lbl.textContent = label;
        row.appendChild(mkLine()); row.appendChild(lbl); row.appendChild(mkLine());
        body.appendChild(row);
        return row;
    }

    // ─── 채팅 검색 전역 옵션 ─────────────────────────────────────────────────
    const reasoningChk = makeRow('추론 블럭 무시');
    reasoningChk.checked = wsSettings.ignoreReasoningBlocks;
    reasoningChk.addEventListener('change', () => { wsSettings.ignoreReasoningBlocks = reasoningChk.checked; saveWsSettings(); });

    const translationChk = makeRow('번역문 우선');
    translationChk.checked = wsSettings.translationSearchEnabled;
    translationChk.addEventListener('change', () => { wsSettings.translationSearchEnabled = translationChk.checked; saveWsSettings(); });

    const ctrlFChk = makeRow('Ctrl+F 단축키 사용');
    ctrlFChk.parentElement.title = 'PC에서 Ctrl/Cmd+F 시 브라우저 기본 찾기 대신 /finds 채팅 검색을 엽니다';
    ctrlFChk.checked = !!wsSettings.ctrlFChatSearch;
    ctrlFChk.addEventListener('change', () => { wsSettings.ctrlFChatSearch = ctrlFChk.checked; saveWsSettings(); });

    // ─── 하이라이트 ─────────────────────────────────────────────────────────
    makeSectionDivider('하이라이트');

    const FOCUS_HL_STYLE = 'background:var(--ws-hl-cur-bg);color:var(--ws-hl-cur-color);padding:0 2px;border-radius:2px;';
    const NORMAL_HL_STYLE = 'background:var(--ws-hl-color);color:inherit;padding:0 2px;border-radius:2px;';

    const posRow = document.createElement('div');
    posRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:4px;';
    const posLbl = document.createElement('label'); posLbl.className = 'ws-label';
    posLbl.style.cssText = 'gap:4px;white-space:nowrap;';
    const posChk = document.createElement('input'); posChk.type = 'checkbox'; posChk.className = 'ws-check';
    const posHlWord = document.createElement('span'); posHlWord.textContent = '하이라이트'; posHlWord.style.cssText = FOCUS_HL_STYLE;
    posLbl.appendChild(posChk); posLbl.appendChild(posHlWord);
    const posInput = document.createElement('input'); posInput.type = 'text';
    posInput.className = 'ws-range-input';
    posInput.autocomplete = 'off'; posInput.autocorrect = 'off'; posInput.autocapitalize = 'off'; posInput.spellcheck = false;
    posInput.style.cssText = 'width:32px;box-sizing:border-box;padding:2px 4px;font-size:11px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;border:1px solid var(--ws-border);border-radius:6px;background:var(--ws-panel2);color:var(--ws-text);outline:none;flex-shrink:0;text-align:right;';
    if (Number.isInteger(WS_DEFAULT_HL_POSITION_PERCENT)) posInput.placeholder = String(WS_DEFAULT_HL_POSITION_PERCENT);
    posInput.value = wsSettings.hlPositionEnabled ? String(wsSettings.hlPositionPercent) : '';
    posChk.checked = wsSettings.hlPositionEnabled;
    posChk.addEventListener('change', () => {
        wsSettings.hlPositionEnabled = posChk.checked;
        posInput.value = wsSettings.hlPositionEnabled ? String(wsSettings.hlPositionPercent) : '';
        saveWsSettings();
    });
    posInput.addEventListener('input', () => {
        const raw = posInput.value.trim();
        if (!/^\d+(\.\d+)?$/.test(raw)) return;
        const n = Number(raw);
        if (n < 0 || n > 100) return;
        wsSettings.hlPositionPercent = n;
        saveWsSettings();
    });
    posRow.appendChild(posLbl); posRow.appendChild(posInput);
    body.appendChild(posRow);

    const hlCurLbl = document.createElement('label'); hlCurLbl.className = 'ws-label';
    hlCurLbl.style.cssText = 'gap:4px;white-space:nowrap;';
    const hlCurChk = document.createElement('input'); hlCurChk.type = 'checkbox'; hlCurChk.className = 'ws-check';
    const hlCurWord = document.createElement('span'); hlCurWord.textContent = '하이라이트'; hlCurWord.style.cssText = FOCUS_HL_STYLE;
    hlCurLbl.appendChild(hlCurChk); hlCurLbl.appendChild(hlCurWord); hlCurLbl.appendChild(document.createTextNode(' 변경'));
    body.appendChild(hlCurLbl);
    hlCurChk.checked = wsSettings.hlCurEnabled;
    hlCurChk.addEventListener('change', () => { wsSettings.hlCurEnabled = hlCurChk.checked; applyWsHlCurColor(); saveWsSettings(); });

    const hlCurRgbaRow = document.createElement('div');
    hlCurRgbaRow.style.cssText = 'display:flex;align-items:center;gap:8px;';
    const hlCurColorInput = document.createElement('input'); hlCurColorInput.type = 'color';
    hlCurColorInput.value = wsSettings.hlCurRgb;
    hlCurColorInput.style.cssText = 'width:26px;height:20px;padding:0;border:1px solid var(--ws-border);border-radius:4px;cursor:pointer;flex-shrink:0;';
    const hlCurAlphaInput = document.createElement('input'); hlCurAlphaInput.type = 'range'; hlCurAlphaInput.min = '0'; hlCurAlphaInput.max = '100';
    hlCurAlphaInput.value = String(wsSettings.hlCurAlpha);
    hlCurAlphaInput.style.cssText = 'flex:1;';
    const onHlCurColorChange = () => {
        wsSettings.hlCurRgb = hlCurColorInput.value; wsSettings.hlCurAlpha = parseInt(hlCurAlphaInput.value, 10);
        applyWsHlCurColor(); saveWsSettings();
    };
    hlCurColorInput.addEventListener('input', onHlCurColorChange);
    hlCurAlphaInput.addEventListener('input', onHlCurColorChange);
    hlCurRgbaRow.appendChild(hlCurColorInput); hlCurRgbaRow.appendChild(hlCurAlphaInput);
    body.appendChild(hlCurRgbaRow);

    const hlLbl = document.createElement('label'); hlLbl.className = 'ws-label';
    hlLbl.style.cssText = 'gap:4px;white-space:nowrap;';
    const hlChk = document.createElement('input'); hlChk.type = 'checkbox'; hlChk.className = 'ws-check';
    const hlWord = document.createElement('span'); hlWord.textContent = '하이라이트'; hlWord.style.cssText = NORMAL_HL_STYLE;
    hlLbl.appendChild(hlChk); hlLbl.appendChild(hlWord); hlLbl.appendChild(document.createTextNode(' 변경'));
    body.appendChild(hlLbl);
    hlChk.checked = wsSettings.hlEnabled;
    hlChk.addEventListener('change', () => { wsSettings.hlEnabled = hlChk.checked; applyWsHlColor(); saveWsSettings(); });

    const rgbaRow = document.createElement('div');
    rgbaRow.style.cssText = 'display:flex;align-items:center;gap:8px;';
    const colorInput = document.createElement('input'); colorInput.type = 'color';
    colorInput.value = wsSettings.hlRgb;
    colorInput.style.cssText = 'width:26px;height:20px;padding:0;border:1px solid var(--ws-border);border-radius:4px;cursor:pointer;flex-shrink:0;';
    const alphaInput = document.createElement('input'); alphaInput.type = 'range'; alphaInput.min = '0'; alphaInput.max = '100';
    alphaInput.value = String(wsSettings.hlAlpha);
    alphaInput.style.cssText = 'flex:1;';
    const onColorChange = () => {
        wsSettings.hlRgb = colorInput.value; wsSettings.hlAlpha = parseInt(alphaInput.value, 10);
        applyWsHlColor(); saveWsSettings();
    };
    colorInput.addEventListener('input', onColorChange);
    alphaInput.addEventListener('input', onColorChange);
    rgbaRow.appendChild(colorInput); rgbaRow.appendChild(alphaInput);
    body.appendChild(rgbaRow);

    // ─── 스티키 노트 ────────────────────────────────────────────────────────
    makeSectionDivider('스티키 노트');
    const stickyRow = document.createElement('div');
    stickyRow.style.cssText = 'display:flex;align-items:center;gap:8px;';
    const stickyColorInput = document.createElement('input'); stickyColorInput.type = 'color';
    stickyColorInput.value = stickyData.rgb;
    stickyColorInput.style.cssText = 'width:26px;height:20px;padding:0;border:1px solid var(--ws-border);border-radius:4px;cursor:pointer;flex-shrink:0;';
    const stickyAlphaInput = document.createElement('input'); stickyAlphaInput.type = 'range'; stickyAlphaInput.min = '0'; stickyAlphaInput.max = '100';
    stickyAlphaInput.value = String(stickyData.alpha);
    stickyAlphaInput.style.cssText = 'flex:1;';
    const onStickyColorChange = () => {
        stickyData.rgb = stickyColorInput.value; stickyData.alpha = parseInt(stickyAlphaInput.value, 10);
        applyStickyColor();
    };
    // 조작 중엔 미리보기만 갱신하고, 확정(change) 시 저장
    stickyColorInput.addEventListener('input', onStickyColorChange);
    stickyAlphaInput.addEventListener('input', onStickyColorChange);
    stickyColorInput.addEventListener('change', () => persistStickyUI());
    stickyAlphaInput.addEventListener('change', () => persistStickyUI());
    stickyRow.appendChild(stickyColorInput); stickyRow.appendChild(stickyAlphaInput);
    body.appendChild(stickyRow);

    // ─── 메시지 삭제 ────────────────────────────────────────────────────────
    makeSectionDivider('메시지 삭제');
    const delLbl = document.createElement('label'); delLbl.className = 'ws-label';
    delLbl.style.cssText = 'gap:5px;white-space:nowrap;';
    const delChk = document.createElement('input'); delChk.type = 'checkbox'; delChk.className = 'ws-check';
    const delText = document.createElement('span');
    delText.textContent = '선택 삭제 모드';
    const delIcon = document.createElement('i');
    delIcon.className = 'fa-solid fa-flask';
    delIcon.style.cssText = 'margin-left:2px;font-size:11px;opacity:0.75;color:var(--ws-text2);';
    delLbl.appendChild(delChk);
    delLbl.appendChild(delText);
    delLbl.appendChild(delIcon);
    body.appendChild(delLbl);

    delChk.id = 'ws-enhanced-delete-chk';
    delChk.checked = !!wsSettings.enhancedDelete;
    delChk.addEventListener('change', () => {
        wsSettings.enhancedDelete = delChk.checked;
        saveWsSettings();
        refreshEnhancedDeleteObserver();
        if (!wsSettings.enhancedDelete) {
            document.body.classList.remove('ws-dell-active');
        }
    });

    // ─── 빠른 답장 버튼 ──────────────────────────────────────────────────────
    makeSectionDivider('빠른 답장 버튼');

    const qrStyleRow = document.createElement('div');
    qrStyleRow.className = 'ws-qr-style-row';
    const qrOptions = [
        { key: 'd', icon: 'fa-solid fa-folder-open',         title: '조약돌 모양 · 스니펫 원본 (다시 클릭하면 기본 테마로 복원)' },
        { key: 'c', icon: 'fa-solid fa-copy',                title: '쿠션 키캡 (다시 클릭하면 기본 테마로 복원)' },
        { key: 'b', icon: 'fa-solid fa-file-lines',          title: '심플 네모 (다시 클릭하면 기본 테마로 복원)' },
        { key: 'a', icon: 'fa-solid fa-pen-to-square',       title: '스티치 모양 (다시 클릭하면 기본 테마로 복원)' },
        { key: 'f', icon: 'fa-solid fa-wand-magic-sparkles', title: '에어캡 모양 (다시 클릭하면 기본 테마로 복원)' },
        { key: 'e', icon: 'fa-solid fa-bookmark',            title: '하트 모양 SVG (다시 클릭하면 기본 테마로 복원)' },
        { key: 'g', icon: 'fa-solid fa-cookie-bite',         title: '쿠키 모양 (다시 클릭하면 기본 테마로 복원)' },
    ];
    const qrButtons = [];

    function syncQrStyleButtons() {
        for (const { key, el } of qrButtons) {
            const active = wsSettings.qrBtnStyle === key;
            el.classList.toggle('ws-qr-opt-active', active);
            el.setAttribute('aria-pressed', String(active));
        }
    }

    for (const opt of qrOptions) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ws-qr-opt-btn ws-qr-opt-${opt.key}`;
        btn.dataset.qrStyle = opt.key;
        btn.title = opt.title;
        btn.setAttribute('aria-label', opt.title);
        btn.innerHTML = `<i class="${opt.icon}"></i>`;
        btn.addEventListener('click', () => {
            wsSettings.qrBtnStyle = (wsSettings.qrBtnStyle === opt.key) ? '' : opt.key;
            saveWsSettings();
            applyWsQrBtnStyle();
            syncQrStyleButtons();
        });
        qrButtons.push({ key: opt.key, el: btn });
        qrStyleRow.appendChild(btn);
    }
    syncQrStyleButtons();
    body.appendChild(qrStyleRow);

    document.body.appendChild(panel);
    raiseToTop(panel);
    requestAnimationFrame(() => requestAnimationFrame(() => {
        const ph = panel.offsetHeight;
        // /finds 첫 패널(createPanel 기본 위치)과 정확히 같은 y값
        const top = Math.max(10, Math.min((window.innerHeight - ph) / 2 - 25, window.innerHeight - ph - 10));
        panel.style.top = `${Math.round(top)}px`;
        panel.style.opacity = '1';
    }));
}

export function registerEditModeCommand() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'edit', helpString: 'Toggle edit settings panel.',
        aliases: ['editmode'],
        callback: () => {
            if (document.getElementById('ws-editmode-panel')) closeEditModePanel();
            else openEditModePanel();
            return '';
        },
    }));
}

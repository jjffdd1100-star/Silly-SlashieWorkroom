// ─── enhanced-delete.js ─────────────────────────────────────────────────────
// /dell 커맨드 및 /del 일괄·범위(ST) 선택 삭제 UI (체크박스 토글·선택 오버레이·일괄/해제 버튼).

import { SlashCommandParser } from '/scripts/slash-commands/SlashCommandParser.js';
import { SlashCommand } from '/scripts/slash-commands/SlashCommand.js';

import { wsSettings } from '../core/state.js';

let _delBtnObserver = null;
let _ensureDeleteExtraButtonsRef = null;

function isEnhancedDeleteActive() {
    return Boolean(wsSettings.enhancedDelete || document.body.classList.contains('ws-dell-active'));
}

export function refreshEnhancedDeleteObserver() {
    if (!_delBtnObserver) return;
    _delBtnObserver.disconnect();
    if (isEnhancedDeleteActive()) {
        const delDialog = document.getElementById('dialogue_del_mes');
        if (delDialog) {
            _delBtnObserver.observe(delDialog, { attributes: true, attributeFilter: ['style', 'class'] });
        }
    }
    _ensureDeleteExtraButtonsRef?.();
}

function exitEnhancedDeleteUI() {
    document.body.classList.remove('ws-dell-active', 'ws-dell-range');
    refreshEnhancedDeleteObserver();
}

function isDeleteModeActive() {
    const anyCheckbox = document.querySelector('#chat .mes .del_checkbox');
    if (!anyCheckbox) return false;
    return getComputedStyle(anyCheckbox).display !== 'none';
}

export async function turnOnEnhancedDelete() {
    const ctx = SillyTavern.getContext();
    if (typeof ctx.executeSlashCommandsWithOptions === 'function') {
        await ctx.executeSlashCommandsWithOptions('/del', { showOutput: false });
    }
    const syncDeleteModeUI = () => {
        const active = isDeleteModeActive();
        document.body.classList.toggle('ws-dell-active', active);
        refreshEnhancedDeleteObserver();
    };
    syncDeleteModeUI();
    setTimeout(syncDeleteModeUI, 50);
}

function groupIntoRanges(sortedIdxs) {
    const ranges = [];
    let start = sortedIdxs[0], prev = sortedIdxs[0];
    for (let i = 1; i < sortedIdxs.length; i++) {
        const cur = sortedIdxs[i];
        if (cur === prev + 1) { prev = cur; continue; }
        ranges.push([start, prev]);
        start = cur; prev = cur;
    }
    ranges.push([start, prev]);
    return ranges;
}

let _isEnhancedDeleting = false;

async function enhancedDeleteSelected() {
    if (_isEnhancedDeleting) return false;
    const selectedEls = Array.from(document.querySelectorAll('#chat .mes.selected'));
    const removedIdxs = selectedEls.map(el => parseInt(el.getAttribute('mesid'), 10)).filter(n => !isNaN(n)).sort((a, b) => a - b);
    if (!removedIdxs.length) { toastr.info('선택된 메시지가 없습니다.', '', { timeOut: 3000 }); return false; }

    const ctx = SillyTavern.getContext();
    if (typeof ctx.executeSlashCommandsWithOptions !== 'function') {
        toastr.error('지원하지 않는 SillyTavern 버전입니다.', '', { timeOut: 4000 });
        return false;
    }

    _isEnhancedDeleting = true;
    try {
        const ranges = groupIntoRanges(removedIdxs);
        for (let i = ranges.length - 1; i >= 0; i--) {
            const [s, e] = ranges[i];
            const arg = s === e ? `${s}` : `${s}-${e}`;
            await ctx.executeSlashCommandsWithOptions(`/cut ${arg}`, { showOutput: false });
        }
        toastr.success(`${removedIdxs.length}개 메시지를 삭제했습니다.`, '', { timeOut: 3000 });
        return true;
    } finally {
        _isEnhancedDeleting = false;
    }
}

function clearAllSelected() {
    document.querySelectorAll('#chat .mes.selected').forEach(el => {
        el.classList.remove('selected');
        const cb = el.querySelector(':scope > .del_checkbox'); if (cb) cb.checked = false;
    });
}

export function initEnhancedDelete() {
    if (window._wsEnhancedDelete) window._wsEnhancedDelete();

    let rangeMode = false;
    let batchBtn = null;
    let boundOkBtn = null;

    function updateBatchBtnState() {
        if (batchBtn) batchBtn.classList.toggle('armed', rangeMode);
        document.body.classList.toggle('ws-dell-range', rangeMode);
    }

    function resetRangeMode() { rangeMode = false; updateBatchBtnState(); }

    function ensureDeleteExtraButtons() {
        if (!isEnhancedDeleteActive()) {
            document.getElementById('ws-del-batch-btn')?.remove();
            document.getElementById('ws-del-clear-btn')?.remove();
            boundOkBtn = null;
            return;
        }
        const okBtn = document.getElementById('dialogue_del_mes_ok');
        if (!okBtn || !okBtn.parentElement) return;

        let clearBtn = document.getElementById('ws-del-clear-btn');
        if (okBtn !== boundOkBtn) {
            document.getElementById('ws-del-batch-btn')?.remove();
            document.getElementById('ws-del-clear-btn')?.remove();
            boundOkBtn = okBtn;

            function makeStitchBtn(id, label) {
                const b = document.createElement('div');
                b.id = id; b.className = 'ws-stitch-btn';
                b.textContent = label;
                return b;
            }

            batchBtn = makeStitchBtn('ws-del-batch-btn', 'ST');
            batchBtn.addEventListener('click', e => {
                e.stopPropagation();
                rangeMode = !rangeMode;
                updateBatchBtnState();
            });

            clearBtn = makeStitchBtn('ws-del-clear-btn', '해제');
            clearBtn.addEventListener('click', e => {
                e.stopPropagation();
                clearAllSelected();
                resetRangeMode();
            });

            okBtn.insertAdjacentElement('beforebegin', clearBtn);
            clearBtn.insertAdjacentElement('beforebegin', batchBtn);
        }

        requestAnimationFrame(() => requestAnimationFrame(() => {
            const okRect = okBtn.getBoundingClientRect();
            const okFontSize = getComputedStyle(okBtn).fontSize;
            const parentStyle = getComputedStyle(okBtn.parentElement);
            const flexGap = parseFloat(parentStyle.columnGap || parentStyle.gap || '0') || 0;
            let marginPx = null;
            if (flexGap > 0) {
                marginPx = 0;
            } else {
                const cancelBtn = document.getElementById('dialogue_del_mes_cancel');
                if (cancelBtn) {
                    const measured = cancelBtn.getBoundingClientRect().left - okRect.right;
                    if (measured > 0) marginPx = measured;
                }
            }
            [batchBtn, clearBtn].forEach(b => {
                if (!b) return;
                if (okRect.height) b.style.height = `${okRect.height}px`;
                if (okFontSize) b.style.fontSize = okFontSize;
            });
            if (marginPx !== null && clearBtn) {
                const isNarrow = window.matchMedia('(max-width: 480px)').matches;
                if (isNarrow) {
                    clearBtn.style.marginLeft = '50px';
                    clearBtn.style.marginRight = '25px';
                } else {
                    clearBtn.style.marginLeft = `${marginPx}px`;
                    clearBtn.style.marginRight = flexGap > 0 ? '0px' : `${Math.max(0, marginPx - 20)}px`;
                }
            }
        }));
    }

    _delBtnObserver = new MutationObserver(() => ensureDeleteExtraButtons());
    _ensureDeleteExtraButtonsRef = ensureDeleteExtraButtons;
    refreshEnhancedDeleteObserver();

    const onMesClickCapture = e => {
        if (!isEnhancedDeleteActive() || !isDeleteModeActive()) return;
        const mesEl = e.target.closest('#chat .mes'); if (!mesEl) return;
        const checkbox = mesEl.querySelector(':scope > .del_checkbox'); if (!checkbox) return;
        e.stopImmediatePropagation(); e.preventDefault();

        const idx = parseInt(mesEl.getAttribute('mesid'), 10);

        if (rangeMode) {
            const allMes = Array.from(document.querySelectorAll('#chat .mes[mesid]'));
            if (!allMes.length) return;
            const lastIdx = Math.max(...allMes.map(el => parseInt(el.getAttribute('mesid'), 10)));
            clearAllSelected();
            allMes.forEach(el => {
                const n = parseInt(el.getAttribute('mesid'), 10);
                if (n >= idx && n <= lastIdx) {
                    el.classList.add('selected');
                    const cb = el.querySelector(':scope > .del_checkbox'); if (cb) cb.checked = true;
                }
            });
            return;
        }

        const nowChecked = !checkbox.checked;
        checkbox.checked = nowChecked;
        mesEl.classList.toggle('selected', nowChecked);
    };

    const onOkClickCapture = e => {
        if (!isEnhancedDeleteActive() || !isDeleteModeActive()) return;
        if (!e.target.closest('#dialogue_del_mes_ok')) return;
        e.stopImmediatePropagation(); e.preventDefault();
        enhancedDeleteSelected().then(didDelete => {
            if (!didDelete) return;
            resetRangeMode();
            document.getElementById('dialogue_del_mes_cancel')?.click();
            document.body.classList.remove('ws-dell-active');
            setTimeout(() => {
                exitEnhancedDeleteUI();
            }, 50);
        });
    };

    const onCancelClick = e => {
        if (e.target.closest('#dialogue_del_mes_cancel')) {
            resetRangeMode();
            setTimeout(() => {
                exitEnhancedDeleteUI();
            }, 50);
        }
    };

    const onTriggerClick = e => {
        if (!e.target.closest?.('#option_delete_mes, .mes_del')) return;
        if (wsSettings.enhancedDelete) {
            document.body.classList.add('ws-dell-active');
            setTimeout(refreshEnhancedDeleteObserver, 50);
        } else {
            document.body.classList.remove('ws-dell-active');
        }
    };

    document.addEventListener('click', onTriggerClick, true);
    document.addEventListener('click', onMesClickCapture, true);
    document.addEventListener('click', onOkClickCapture, true);
    document.addEventListener('click', onCancelClick, true);
    window._wsEnhancedDelete = () => {
        resetRangeMode();
        document.removeEventListener('click', onTriggerClick, true);
        document.removeEventListener('click', onMesClickCapture, true);
        document.removeEventListener('click', onOkClickCapture, true);
        document.removeEventListener('click', onCancelClick, true);
        _delBtnObserver?.disconnect();
        _delBtnObserver = null;
        _ensureDeleteExtraButtonsRef = null;
        window._wsEnhancedDelete = null;
    };
}

export function registerDellCommand() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'dell',
        helpString: 'Enter enhanced message delete mode with custom buttons.',
        callback: async () => {
            await turnOnEnhancedDelete();
            return '';
        },
    }));
}

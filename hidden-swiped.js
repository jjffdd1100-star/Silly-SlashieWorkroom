// ─── hidden-swiped.js ──────────────────────────────────────────────────────
// /hidden (숨긴 메시지 조회·핀·숨김 토글) / /swiped (다중 스와이프 메시지 목록)
// /hidealarm (지정 메시지 숨김 변경 감지 알림)

import { SlashCommandParser } from '/scripts/slash-commands/SlashCommandParser.js';
import { SlashCommand } from '/scripts/slash-commands/SlashCommand.js';
import { ARGUMENT_TYPE, SlashCommandArgument } from '/scripts/slash-commands/SlashCommandArgument.js';

import { parseRange, stripText, stripLeadingTagBlock } from './utils.js';
import { getChat, loadAndScrollTo } from './state.js';
import { createPanel, getPanelBody, closePanel } from './panel-ui.js';
import { createMessageEnumProvider } from './slash-autocomplete.js';

// ─── /hidden 스크롤 고정(핀) 저장 (채팅별 localStorage) ───────────────────────
function getHiddenPinKey() {
    try {
        const ctx = SillyTavern.getContext();
        return 'ws-hidden-pin-' + (ctx.chatId ?? ctx.characterId ?? 'default');
    } catch { return 'ws-hidden-pin-default'; }
}

function loadHiddenPinRatio() {
    try {
        const raw = localStorage.getItem(getHiddenPinKey());
        if (raw === null) return null;
        const n = parseFloat(raw);
        return (Number.isFinite(n) && n >= 0 && n <= 1) ? n : null;
    } catch { return null; }
}

function saveHiddenPinRatio(ratio) {
    try {
        if (ratio === null) localStorage.removeItem(getHiddenPinKey());
        else localStorage.setItem(getHiddenPinKey(), String(ratio));
    } catch { }
}

// ─── 숨김 알림 감지 (지정 대상이 있을 때만 활성) ─────────────────────────────
let _hideAlarmObserver = null;

function checkHideAlarmBreaches() {
    const chat = getChat();
    if (!Array.isArray(chat)) return;
    let changed = false;
    let remaining = 0;
    chat.forEach((msg, idx) => {
        if (!msg) return;
        if (msg.extra?.wsHideProof) {
            if (msg.is_system) {
                delete msg.extra.wsHideProof;
                changed = true;
                toastr.warning(`${idx}번 메시지가 숨겨졌습니다.`, '', { timeOut: 0, extendedTimeOut: 0, closeButton: true, tapToDismiss: false });
            } else {
                remaining++;
            }
        }
    });
    if (changed) SillyTavern.getContext().saveChat?.();
    if (remaining === 0 && _hideAlarmObserver) {
        _hideAlarmObserver.disconnect();
        _hideAlarmObserver = null;
    }
}

function ensureHideAlarmWatcher() {
    if (_hideAlarmObserver) return;
    const chatEl = document.getElementById('chat');
    if (!chatEl) return;
    let scheduled = false;
    const schedule = () => {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => { scheduled = false; checkHideAlarmBreaches(); });
    };
    _hideAlarmObserver = new MutationObserver(schedule);
    _hideAlarmObserver.observe(chatEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['is_system'] });
}

let _hideAlarmChatHooked = false;
export function initHideAlarmWatcher() {
    const chat = getChat();
    const hasAny = Array.isArray(chat) && chat.some(msg => msg?.extra?.wsHideProof);
    if (hasAny) {
        ensureHideAlarmWatcher();
    } else if (_hideAlarmObserver) {
        _hideAlarmObserver.disconnect();
        _hideAlarmObserver = null;
    }
    if (!_hideAlarmChatHooked) {
        _hideAlarmChatHooked = true;
        const ctx = SillyTavern.getContext();
        const evtChatChanged = ctx?.event_types?.CHAT_CHANGED ?? 'chat_id_changed';
        const evtChatLoaded = ctx?.event_types?.CHAT_LOADED ?? 'chatLoaded';
        ctx?.eventSource?.on?.(evtChatChanged, () => initHideAlarmWatcher());
        ctx?.eventSource?.on?.(evtChatLoaded, () => initHideAlarmWatcher());
    }
}

function renderSwipedPanel() {
    const PANEL_ID = 'ws-swipelist-panel';
    const chat = getChat();
    if (!Array.isArray(chat)) return;
    const swipeIdxs = chat.map((msg, idx) => (msg?.swipes && msg.swipes.length > 1) ? idx : null).filter(idx => idx !== null);
    if (!swipeIdxs.length) { closePanel(PANEL_ID); toastr.info('스와이프가 있는 메시지가 없습니다.', '', { timeOut: 5000 }); return; }
    const panel = createPanel(PANEL_ID), body = getPanelBody(panel);
    const title = document.createElement('div'); title.style.cssText = 'font-weight:600;margin-bottom:10px;';
    title.textContent = `스와이프 메시지 ${swipeIdxs.length}개`;
    body.appendChild(title);
    const list = document.createElement('div'); list.className = 'ws-thin-scroll'; list.style.cssText = 'max-height:400px;overflow-y:auto;';
    swipeIdxs.forEach(idx => {
        const msg = chat[idx];
        const plain = stripText(stripLeadingTagBlock(msg.mes));
        const item = document.createElement('div'); item.className = 'ws-result-item';
        item.style.cssText = 'display:flex;align-items:center;gap:6px;padding:5px 8px;border-radius:6px;cursor:pointer;';
        const num = document.createElement('span'); num.style.cssText = 'color:var(--ws-text2);flex-shrink:0;min-width:3em;font-size:11px;'; num.textContent = `#${idx}`;
        const txt = document.createElement('span'); txt.style.cssText = 'color:var(--ws-text);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        txt.textContent = plain.slice(0, 46) + (plain.length > 46 ? '…' : '');
        const count = document.createElement('span'); count.style.cssText = 'color:var(--ws-text2);flex-shrink:0;font-size:11px;';
        count.textContent = `${(msg.swipe_id ?? 0) + 1}/${msg.swipes.length}`;
        item.appendChild(num); item.appendChild(txt); item.appendChild(count);
        item.addEventListener('click', () => loadAndScrollTo(idx));
        list.appendChild(item);
    });
    body.appendChild(list);
}

export function registerHiddenSwipedCommands() {
    // ─── /hidden ──────────────────────────────────────────────────────────
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'hidden', helpString: 'List hidden messages.',
        callback: () => {
            const PANEL_ID = 'ws-hidden-panel';
            if (document.getElementById(PANEL_ID)) { closePanel(PANEL_ID); return ''; }
            const chat = getChat();
            if (!Array.isArray(chat)) return '';
            const hiddenIdxs = chat.map((msg, idx) => msg?.is_system ? idx : null).filter(idx => idx !== null);
            const protectedIdxs = chat.map((msg, idx) => (msg?.extra?.wsHideProof && !msg.is_system) ? idx : null).filter(idx => idx !== null);
            if (!hiddenIdxs.length && !protectedIdxs.length) { toastr.info('숨겨진 메시지가 없습니다.', '', { timeOut: 5000 }); return ''; }
            let pinnedRatio = loadHiddenPinRatio();
            let lastPinSourceIdx = null;
            const panel = createPanel(PANEL_ID), body = getPanelBody(panel);
            let list = null;
            if (hiddenIdxs.length) {
                const titleRow = document.createElement('div'); titleRow.style.cssText = 'display:flex;align-items:center;gap:6px;margin-bottom:10px;';
                const title = document.createElement('div'); title.style.cssText = 'font-weight:600;';
                title.textContent = `숨김 메시지 ${hiddenIdxs.length}개`;
                const pinIcon = document.createElement('i'); pinIcon.className = 'fa-solid fa-map-pin';
                pinIcon.title = '탭: 현재 스크롤 위치 고정/해제';
                pinIcon.style.cssText = 'font-size:13px;flex-shrink:0;cursor:pointer;';
                const updatePinIcon = () => {
                    pinIcon.style.opacity = pinnedRatio !== null ? '1' : '0.3';
                    pinIcon.style.color = pinnedRatio !== null ? 'var(--ws-pin-color)' : 'var(--ws-text2)';
                };
                updatePinIcon();
                function setPin(sourceIdx) {
                    const maxScroll = list.scrollHeight - list.clientHeight;
                    pinnedRatio = maxScroll > 0 ? list.scrollTop / maxScroll : 0;
                    lastPinSourceIdx = sourceIdx;
                    saveHiddenPinRatio(pinnedRatio);
                    updatePinIcon();
                }
                function clearPin() {
                    pinnedRatio = null; lastPinSourceIdx = null;
                    saveHiddenPinRatio(null);
                    updatePinIcon();
                }
                pinIcon.addEventListener('click', () => { pinnedRatio !== null ? clearPin() : setPin(null); });
                titleRow.appendChild(title); titleRow.appendChild(pinIcon);
                body.appendChild(titleRow);
                list = document.createElement('div'); list.className = 'ws-thin-scroll'; list.style.cssText = 'max-height:400px;overflow-y:auto;margin-bottom:14px;';
                hiddenIdxs.forEach(idx => {
                    if (!chat?.[idx]) return;
                    const plain = stripText(stripLeadingTagBlock(chat[idx].mes || ''));
                    const item = document.createElement('div'); item.className = 'ws-result-item';
                    item.style.cssText = 'display:flex;align-items:center;gap:6px;';
                    const num = document.createElement('span'); num.style.cssText = 'color:var(--ws-text2);flex-shrink:0;min-width:3em;font-size:11px;cursor:pointer;'; num.textContent = `#${idx}`;
                    num.title = '클릭: 현재 스크롤 위치 고정/해제(다른 번호를 누르면 덮어쓰기)';
                    num.addEventListener('click', e => {
                        e.stopPropagation();
                        (pinnedRatio !== null && lastPinSourceIdx === idx) ? clearPin() : setPin(idx);
                    });
                    const txt = document.createElement('span'); txt.style.cssText = 'color:var(--ws-text);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
                    txt.textContent = plain.slice(0, 46) + (plain.length > 46 ? '…' : '');
                    let isHidden = !!chat[idx].is_system;
                    const ghost = document.createElement('i'); ghost.className = 'fa-solid fa-ghost'; ghost.title = '숨김 토글';
                    ghost.style.cssText = 'flex-shrink:0;font-size:13px;padding:4px 7px;border-radius:6px;cursor:pointer;background:transparent;';
                    const upd = () => { ghost.style.opacity = isHidden ? '0.85' : '0.22'; ghost.style.color = isHidden ? 'var(--ws-text)' : 'var(--ws-text2)'; };
                    upd();
                    ghost.addEventListener('pointerenter', () => { ghost.style.background = 'rgba(255,255,255,0.25)'; });
                    ghost.addEventListener('pointerleave', () => { ghost.style.background = 'transparent'; });
                    ghost.addEventListener('click', async e => {
                        e.stopPropagation();
                        const ctx = SillyTavern.getContext();
                        if (typeof ctx.executeSlashCommandsWithOptions !== 'function') {
                            toastr.error('지원하지 않는 SillyTavern 버전입니다.', '', { timeOut: 4000 });
                            return;
                        }
                        isHidden = !isHidden; upd();
                        await ctx.executeSlashCommandsWithOptions(`/${isHidden ? 'hide' : 'unhide'} ${idx}`, { showOutput: false });
                    });
                    item.appendChild(num); item.appendChild(txt); item.appendChild(ghost);
                    item.addEventListener('click', () => loadAndScrollTo(idx));
                    list.appendChild(item);
                });
                body.appendChild(list);
            }

            if (protectedIdxs.length) {
                const proofTitle = document.createElement('div');
                proofTitle.style.cssText = 'font-size:10.5px;color:var(--ws-text2);margin:2px 0 4px;';
                proofTitle.textContent = '숨김 알림 지정됨';
                body.appendChild(proofTitle);
                const proofRow = document.createElement('div');
                proofRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px 10px;margin-bottom:10px;';
                protectedIdxs.forEach(idx => {
                    const n = document.createElement('span');
                    n.textContent = `#${idx}`;
                    n.style.cssText = 'font-size:10.5px;color:var(--ws-text2);cursor:pointer;';
                    n.addEventListener('click', () => loadAndScrollTo(idx));
                    proofRow.appendChild(n);
                });
                body.appendChild(proofRow);
            }

            requestAnimationFrame(() => {
                if (pinnedRatio === null || !list) return;
                const maxScroll = list.scrollHeight - list.clientHeight;
                list.scrollTop = maxScroll * pinnedRatio;
            });
            return '';
        },
    }));

    // ─── /swiped ─────────────────────────────────────────────────────────
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'swiped', helpString: 'List messages with swipes.',
        callback: () => {
            const PANEL_ID = 'ws-swipelist-panel';
            if (document.getElementById(PANEL_ID)) { closePanel(PANEL_ID); return ''; }
            renderSwipedPanel();
            return '';
        },
    }));

    // ─── /hidealarm ──────────────────────────────────────────────────────
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'hidealarm', helpString: 'Notify when message is hidden. Usage: /hidealarm 5 or /hidealarm 0-5',
        unnamedArgumentList: [SlashCommandArgument.fromProps({
            description: 'Message index or range, e.g. 5 or 0-5',
            typeList: [ARGUMENT_TYPE.STRING],
            isRequired: true,
            enumProvider: createMessageEnumProvider({ allowRange: true }),
        })],
        callback: (_a, value) => {
            const idxs = parseRange(String(value ?? '').trim());
            const chat = getChat();
            if (!idxs || !Array.isArray(chat)) return '';
            const valid = idxs.filter(idx => chat[idx]);
            if (!valid.length) return '';
            valid.forEach(idx => {
                if (!chat[idx].extra) chat[idx].extra = {};
                chat[idx].extra.wsHideProof = true;
            });
            SillyTavern.getContext().saveChat?.();
            ensureHideAlarmWatcher();
            const label = valid.length === 1 ? `${valid[0]}번 메시지가` : `${valid.length}개 메시지가`;
            toastr.success(`${label} 숨겨지면 알려드릴게요.`, '', { timeOut: 3000 });
            return '';
        },
    }));
}

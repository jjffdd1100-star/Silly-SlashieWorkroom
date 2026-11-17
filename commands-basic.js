// ─── commands-basic.js ──────────────────────────────────────────────────────
// 기본 채팅 조작·이동·스크롤·접기·복사·글자수·카탈로그·초기화 커맨드 모음:
// /collapse /expand /up /down /goto /message-button /message-bottom /message-mb
// /chat-button /chat-bottom /move /undo /clip /word /slashie /deleteSlashielocalStorage

import { SlashCommandParser } from '/scripts/slash-commands/SlashCommandParser.js';
import { SlashCommand } from '/scripts/slash-commands/SlashCommand.js';
import { ARGUMENT_TYPE, SlashCommandArgument } from '/scripts/slash-commands/SlashCommandArgument.js';

import { parseRange, stripText, expandDetails, stripLeadingTagBlock, stripReasoningBlocks } from './utils.js';
import {
    SUMMARY, getChat, editMessage,
    loadMessagesUntil, loadAndScrollTo, copyText, copyFullChat, getSearchableText,
    resetSlashieLocalStorage, getMoveSnapshot, setMoveSnapshot, getLastChatSelection,
} from './state.js';
import { createPanel, getPanelBody, closePanel } from './panel-ui.js';
import { resetStickyUI } from './sticky.js';
import { refreshEnhancedDeleteObserver } from './enhanced-delete.js';
import { closeEditModePanel } from './edit-settings.js';
import { syncAllBaselines } from './restore.js';

// ─── 이동 엔진 (reload 없이 배열+DOM 직접 패치) ──────────────────────────────
async function ensureRangeLoaded(minIdx, maxIdx) {
    const allPresent = () => {
        for (let i = minIdx; i <= maxIdx; i++) if (!document.querySelector(`#chat [mesid="${i}"]`)) return false;
        return true;
    };
    return loadMessagesUntil(allPresent, { maxBatches: 200, timeoutMs: 12000 });
}

// fromStart~fromEnd를 to 위치로 이동 (실패 시 null)
async function performBlockMove(fromStart, fromEnd, to) {
    const chat = getChat();
    if (!Array.isArray(chat)) return null;
    const len = fromEnd - fromStart + 1;
    const clampedTo = Math.max(0, Math.min(to, chat.length));
    const lo = Math.min(fromStart, clampedTo);
    const hi = Math.max(fromEnd, clampedTo >= chat.length ? chat.length - 1 : clampedTo);

    const loaded = await ensureRangeLoaded(lo, hi);
    if (!loaded) { toastr.error('메시지를 불러오지 못했습니다.', '', { timeOut: 4000 }); return null; }

    // 1) 배열 이동
    const idxs = Array.from({ length: len }, (_, i) => fromStart + i);
    const set = new Set(idxs);
    const msgs = idxs.map(i => chat[i]);
    const rem = chat.filter((_, i) => !set.has(i));
    const before = idxs.filter(i => i < clampedTo).length;
    const adj = Math.max(0, Math.min(clampedTo - before, rem.length));

    // 2) DOM 이동 (원본 mesid 변경 전 앵커 확정)
    const chatEl = document.getElementById('chat');
    const blockNodes = idxs.map(i => chatEl?.querySelector(`[mesid="${i}"]`));
    if (!chatEl || !blockNodes.every(Boolean)) {
        toastr.error('메시지 이동에 실패했습니다.', '', { timeOut: 4000 });
        return null;
    }
    {
        let anchorNode = null;
        if (adj < fromStart) {
            anchorNode = chatEl.querySelector(`[mesid="${adj}"]`);
        } else if (adj < rem.length) {
            const anchorOrigIdx = fromEnd + 1 + (adj - fromStart);
            anchorNode = chatEl.querySelector(`[mesid="${anchorOrigIdx}"]`);
        } // else adj === rem.length → 맨 끝에 append (anchorNode 없음)

        const frag = document.createDocumentFragment();
        blockNodes.forEach(n => frag.appendChild(n));
        if (anchorNode) chatEl.insertBefore(frag, anchorNode);
        else chatEl.appendChild(frag);

        // 3) 영향받은 구간[lo,hi]의 mesid만 새 DOM 순서에 맞춰 재계산
        const zoneNodes = Array.from(chatEl.querySelectorAll('.mes[mesid]')).filter(el => {
            const n = parseInt(el.getAttribute('mesid'), 10);
            return n >= lo && n <= hi;
        });
        zoneNodes.forEach((el, i) => el.setAttribute('mesid', String(lo + i)));
    }

    // 4) 배열 확정 + 즉시 저장 + 복원 베이스라인 동기화
    chat.length = 0; chat.push(...rem.slice(0, adj), ...msgs, ...rem.slice(adj));
    await SillyTavern.getContext().saveChat?.();
    syncAllBaselines();

    return { blockStart: adj, blockEnd: adj + len - 1, target: fromStart };
}

// ─── Memory Books 경계선 인덱스 조회 ─────────────────────────────────────────
function getMessageMbIndex() {
    const divider = document.querySelector('div.stmb_memory_boundary_divider');
    if (!divider) return '';
    const mes = divider.closest('.mes[mesid]');
    if (mes) return mes.getAttribute('mesid') || '';
    let el = divider.nextElementSibling;
    while (el) {
        if (el.matches?.('.mes[mesid]')) return el.getAttribute('mesid') || '';
        el = el.nextElementSibling;
    }
    el = divider.previousElementSibling;
    while (el) {
        if (el.matches?.('.mes[mesid]')) return el.getAttribute('mesid') || '';
        el = el.previousElementSibling;
    }
    return '';
}

// ─── /slashie (슬래시 커맨드 목록 패널) ─────────────────────────────────────
const SLASHIE_COMMAND_CATEGORIES = [
    {
        category: '검색 · 치환 · 비교',
        items: [
            { cmd: '/finds', desc: '채팅 내 키워드 검색 및 하이라이트 점프' },
            { cmd: '/change', desc: '채팅 내 단어 검토 및 일괄 치환' },
            { cmd: '/difference', desc: '텍스트·메시지·스와이프 Diff 비교 및 편집' },
        ],
    },
    {
        category: '메시지 편집 · 복구',
        items: [
            { cmd: '/restore', desc: '최근 수정·삭제 기록 확인 및 복구' },
            { cmd: '/move', desc: '메시지 또는 범위를 지정 인덱스로 이동' },
            { cmd: '/undo', desc: '방금 /move로 옮긴 메시지 순서 되돌리기' },
            { cmd: '/dell', desc: '범위·일괄 선택 삭제 모드 켜기' },
            { cmd: '/collapse', desc: '지정 메시지를 접기(<details>) 태그로 감싸기' },
            { cmd: '/expand', desc: '접기(<details>) 태그 해제' },
        ],
    },
    {
        category: '메모 · 상태 관리',
        items: [
            { cmd: '/sticky', desc: '화면 위 포스트잇 메모장 열기/닫기' },
            { cmd: '/index', desc: '메시지에 인덱스 메모 스티커 추가·수정' },
            { cmd: '/indexed', desc: '인덱스가 달린 메시지 목록 조회' },
            { cmd: '/hidden', desc: '숨김 처리된 메시지 목록 조회' },
            { cmd: '/hidealarm', desc: '지정 메시지 숨김 변경 시 알림 표시' },
            { cmd: '/swiped', desc: '스와이프가 여러 개인 메시지 목록 조회' },
        ],
    },
    {
        category: '채팅 탐색',
        items: [
            { cmd: '/goto', desc: '지정 번호의 메시지로 바로 이동' },
            { cmd: '/up', desc: '채팅 최상단으로 스크롤' },
            { cmd: '/down', desc: '채팅 최하단으로 스크롤' },
            { cmd: '/chat-button', desc: '채팅 화면을 한 스텝 위로 스크롤' },
            { cmd: '/chat-bottom', desc: '채팅 화면을 한 스텝 아래로 스크롤' },
            { cmd: '/message-button', desc: '현재 화면 맨 위 메시지 경계로 이동 후 메뉴 열기' },
            { cmd: '/message-bottom', desc: '현재 화면 맨 아래 메시지 경계로 이동' },
            { cmd: '/message-mb', desc: 'Memory Books 경계선 이동 및 인덱스 반환' },
        ],
    },
    {
        category: '캐릭터 각색 · 유틸리티',
        items: [
            { cmd: '/fempov', desc: '캐릭터 설명·인사말을 FemPOV로 변환 후 검토' },
            { cmd: '/quickau', desc: '캐릭터 설명·첫 메시지를 원하는 AU로 각색' },
            { cmd: '/naming', desc: '오프라인 한국어·영어 이름 생성 & 영어 애칭 검색' },
            { cmd: '/convert', desc: '단위·나이·D-day·환율($/£) 변환기' },
            { cmd: '/clip', desc: '선택 텍스트·입력창·메시지·전체 채팅 복사' },
            { cmd: '/word', desc: '채팅·지정 범위 글자 수 및 단어 수 계산' },
            { cmd: '/fonta', desc: 'FontAwesome 아이콘·유니코드 검색 및 복사' },
            { cmd: '/fontb', desc: '특수 유니코드 폰트 변환기' },
        ],
    },
    {
        category: '설정 · 안내',
        items: [
            { cmd: '/edit', desc: 'Slashie 세부 설정 패널 열기/닫기' },
            { cmd: '/slashie', desc: 'Slashie 슬래시 커맨드 목록 보기' },
            { cmd: '/deleteSlashielocalStorage', desc: '브라우저 localStorage 내 Slashie 데이터 삭제 및 기본값 초기화' },
        ],
    },
];

function openSlashieCommandsPanel() {
    const PANEL_ID = 'ws-slashie-panel';
    if (document.getElementById(PANEL_ID)) { closePanel(PANEL_ID); return; }

    const panel = createPanel(PANEL_ID);
    panel.style.width = 'min(420px, 92vw)';
    const body = getPanelBody(panel);

    const allItems = SLASHIE_COMMAND_CATEGORIES.flatMap(g => g.items);
    let sortMode = 'category'; // 'category' | 'alpha'

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;';

    const titleWrap = document.createElement('div');
    titleWrap.style.cssText = 'display:flex;align-items:center;gap:6px;font-weight:600;font-size:13px;';
    titleWrap.innerHTML = `<i class="fa-solid fa-terminal" style="font-size:12px;color:var(--ws-text2);"></i><span>커맨드</span><span style="font-size:11px;font-weight:400;color:var(--ws-text2);">${allItems.length}개</span>`;

    const seg = document.createElement('div');
    seg.className = 'ws-diff-seg';
    const catBtn = document.createElement('button');
    catBtn.type = 'button';
    catBtn.textContent = '분류순';
    const alphaBtn = document.createElement('button');
    alphaBtn.type = 'button';
    alphaBtn.textContent = 'A–Z';
    seg.appendChild(catBtn);
    seg.appendChild(alphaBtn);

    header.appendChild(titleWrap);
    header.appendChild(seg);
    body.appendChild(header);

    const list = document.createElement('div');
    list.className = 'ws-thin-scroll';
    list.style.cssText = 'max-height:420px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;';
    body.appendChild(list);

    function createCommandRow({ cmd, desc }) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:6px 10px;border-radius:7px;background:var(--ws-panel2);border:1px solid var(--ws-border);overflow:hidden;';

        const cmdCol = document.createElement('span');
        cmdCol.style.cssText = 'min-width:116px;flex-shrink:0;text-align:left;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;font-weight:600;color:var(--ws-text);white-space:nowrap;';
        cmdCol.textContent = cmd;

        const descCol = document.createElement('span');
        descCol.className = 'ws-slashie-desc';
        descCol.style.cssText = 'flex:1;min-width:0;text-align:left;font-size:11.5px;line-height:1.4;color:var(--ws-text2);white-space:nowrap;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;scrollbar-width:none;touch-action:pan-x pan-y;';
        descCol.textContent = desc;

        row.appendChild(cmdCol);
        row.appendChild(descCol);
        return row;
    }

    function renderList() {
        catBtn.classList.toggle('active', sortMode === 'category');
        alphaBtn.classList.toggle('active', sortMode === 'alpha');
        list.innerHTML = '';

        if (sortMode === 'category') {
            SLASHIE_COMMAND_CATEGORIES.forEach((group, idx) => {
                const catLabel = document.createElement('div');
                catLabel.style.cssText = `font-size:11px;font-weight:600;color:var(--ws-text2);padding:${idx === 0 ? '2px' : '8px'} 2px 3px;`;
                catLabel.textContent = group.category;
                list.appendChild(catLabel);
                group.items.forEach(item => list.appendChild(createCommandRow(item)));
            });
        } else {
            const sorted = [...allItems].sort((a, b) => a.cmd.localeCompare(b.cmd, 'en'));
            sorted.forEach(item => list.appendChild(createCommandRow(item)));
        }
        list.scrollTop = 0;
    }

    catBtn.addEventListener('click', () => {
        if (sortMode === 'category') return;
        sortMode = 'category';
        renderList();
    });
    alphaBtn.addEventListener('click', () => {
        if (sortMode === 'alpha') return;
        sortMode = 'alpha';
        renderList();
    });

    renderList();
}

export function registerBasicCommands() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'collapse', helpString: 'Wrap message(s) in details tag. Usage: /collapse 2 or /collapse 2-5',
        unnamedArgumentList: [SlashCommandArgument.fromProps({ description: 'Message index or range', typeList: [ARGUMENT_TYPE.STRING], isRequired: true })],
        callback: async (_a, value) => {
            const idxs = parseRange(value); if (!idxs) return '';
            for (const idx of idxs) {
                const msg = getChat()?.[idx];
                if (!msg || msg.mes.includes(`<summary>${SUMMARY}</summary>`)) continue;
                await editMessage(idx, `<details>\n<summary>${SUMMARY}</summary>\n\n${msg.mes}\n\n</details>`, true);
            }
            await SillyTavern.getContext().saveChat?.();
            document.querySelector(`[mesid="${idxs[idxs.length - 1]}"]`)?.scrollIntoView({ block: 'start' }); return '';
        },
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'expand', helpString: 'Unwrap message(s) from details tag. Usage: /expand 2 or /expand 2-5',
        unnamedArgumentList: [SlashCommandArgument.fromProps({ description: 'Message index or range', typeList: [ARGUMENT_TYPE.STRING], isRequired: true })],
        callback: async (_a, value) => {
            const idxs = parseRange(value); if (!idxs) return '';
            for (const idx of idxs) {
                const msg = getChat()?.[idx];
                if (!msg || !/<details\b[^>]*>/i.test(msg.mes)) continue;
                await editMessage(idx, expandDetails(msg.mes), true);
            }
            await SillyTavern.getContext().saveChat?.();
            document.querySelector(`[mesid="${idxs[idxs.length - 1]}"]`)?.scrollIntoView({ block: 'start' }); return '';
        },
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'up', helpString: 'Scroll to top of chat.',
        callback: () => { document.getElementById('chat')?.scrollTo({ top: 0 }); return ''; },
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'down', helpString: 'Scroll to bottom of chat.',
        callback: () => { const c = document.getElementById('chat'); if (c) c.scrollTo({ top: c.scrollHeight }); return ''; },
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'message-button', helpString: 'Scroll to topmost message and open menu.',
        callback: () => {
            const chatEl = document.getElementById('chat'); if (!chatEl) return '';
            const chatRect = chatEl.getBoundingClientRect();
            for (const mes of chatEl.querySelectorAll('.mes[mesid]')) {
                if (mes.getBoundingClientRect().bottom > chatRect.top) {
                    mes.scrollIntoView({ block: 'start' });
                    setTimeout(() => {
                        mes.querySelector('div.mes_button.extraMesButtonsHint.fa-solid.fa-ellipsis.interactable')?.click();
                    }, 0);
                    break;
                }
            }
            return '';
        },
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'message-bottom', helpString: 'Scroll to bottommost message.',
        callback: () => {
            const chatEl = document.getElementById('chat'); if (!chatEl) return '';
            const chatRect = chatEl.getBoundingClientRect();
            const all = chatEl.querySelectorAll('.mes[mesid]');
            for (let i = all.length - 1; i >= 0; i--) {
                const mes = all[i];
                if (mes.getBoundingClientRect().top < chatRect.bottom) {
                    mes.scrollIntoView({ block: 'end' });
                    break;
                }
            }
            return '';
        },
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'chat-button', helpString: 'Scroll one step up.',
        callback: () => {
            const chatEl = document.getElementById('chat'); if (!chatEl) return '';
            const chatRect = chatEl.getBoundingClientRect();
            const all = Array.from(chatEl.querySelectorAll('.mes[mesid]'));
            for (let i = 0; i < all.length; i++) {
                const mes = all[i];
                const mesRect = mes.getBoundingClientRect();
                if (mesRect.bottom > chatRect.top + 4) {
                    const currentIdx = parseInt(mes.getAttribute('mesid'), 10);
                    // 1) 메시지의 중간을 보고 있다면(상단이 위로 잘려있음) -> 해당 메시지 상단으로 정렬
                    if (mesRect.top < chatRect.top - 6) {
                        mes.scrollIntoView({ block: 'start' });
                    } else if (!isNaN(currentIdx) && currentIdx > 0) {
                        // 2) 이미 상단에 맞춰져 있다면 -> 이전 메시지의 상단으로 이동
                        const prevEl = chatEl.querySelector(`[mesid="${currentIdx - 1}"]`);
                        if (prevEl) {
                            prevEl.scrollIntoView({ block: 'start' });
                        } else {
                            loadAndScrollTo(currentIdx - 1);
                        }
                    }
                    break;
                }
            }
            return '';
        },
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'chat-bottom', helpString: 'Scroll one step down.',
        callback: () => {
            const chatEl = document.getElementById('chat'); if (!chatEl) return '';
            const chatRect = chatEl.getBoundingClientRect();
            const all = Array.from(chatEl.querySelectorAll('.mes[mesid]'));
            const chat = getChat();
            if (!Array.isArray(chat)) return '';
            for (let i = all.length - 1; i >= 0; i--) {
                const mes = all[i];
                const mesRect = mes.getBoundingClientRect();
                if (mesRect.top < chatRect.bottom - 4) {
                    const currentIdx = parseInt(mes.getAttribute('mesid'), 10);
                    // 1) 메시지의 중간을 보고 있다면(하단이 아래로 잘려있음) -> 해당 메시지 하단으로 정렬
                    if (mesRect.bottom > chatRect.bottom + 6) {
                        mes.scrollIntoView({ block: 'end' });
                    } else if (!isNaN(currentIdx) && currentIdx < chat.length - 1) {
                        // 2) 이미 하단에 맞춰져 있다면 -> 다음 메시지의 하단으로 이동
                        const nextEl = chatEl.querySelector(`[mesid="${currentIdx + 1}"]`);
                        if (nextEl) {
                            nextEl.scrollIntoView({ block: 'end' });
                        } else {
                            loadAndScrollTo(currentIdx + 1);
                        }
                    }
                    break;
                }
            }
            return '';
        },
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'message-mb', helpString: 'Scroll to Memory Books boundary and get its message index.',
        callback: () => {
            const divider = document.querySelector('div.stmb_memory_boundary_divider');
            divider?.scrollIntoView({ block: 'start' });
            return getMessageMbIndex();
        },
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'goto', helpString: 'Scroll to message by index. Usage: /goto 5',
        unnamedArgumentList: [SlashCommandArgument.fromProps({ description: 'Message index', typeList: [ARGUMENT_TYPE.NUMBER], isRequired: true })],
        callback: (_a, value) => {
            const idx = parseInt(value, 10); if (isNaN(idx)) return '';
            const chat = getChat();
            if (!Array.isArray(chat) || !chat.length) { toastr.warning('채팅 메시지가 없습니다.'); return ''; }
            if (idx < 0 || idx >= chat.length) { toastr.warning(`0~${chat.length - 1} 사이의 숫자를 입력해 주세요.`); return ''; }
            loadAndScrollTo(idx); return '';
        },
    }));

    // ─── /move ────────────────────────────────────────────────────────────
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'move', helpString: 'Move message(s) to target index. Usage: /move 2 10',
        unnamedArgumentList: [SlashCommandArgument.fromProps({ description: 'Source index or range, then target index', typeList: [ARGUMENT_TYPE.STRING], isRequired: true })],
        callback: async (_a, value) => {
            const parts = String(value).trim().split(/\s+/);
            if (parts.length !== 2) return '';
            const idxs = parseRange(parts[0]);
            if (!idxs || !idxs.length || !/^\d+$/.test(parts[1])) return '';
            const to = parseInt(parts[1], 10);
            const chat = getChat();
            const fromStart = idxs[0], fromEnd = idxs[idxs.length - 1];
            if (!Array.isArray(chat) || fromStart < 0 || fromEnd >= chat.length || to < 0 || to > chat.length) {
                toastr.error('메시지 범위를 벗어났습니다.', '', { timeOut: 3000 });
                return '';
            }
            if ((to >= fromStart && to <= fromEnd) || to === fromEnd + 1) { toastr.error('올바르지 않은 요청입니다.', '', { timeOut: 3000 }); return ''; }
            const result = await performBlockMove(fromStart, fromEnd, to);
            if (!result) return '';
            setMoveSnapshot(result);
            loadAndScrollTo(result.blockStart);
            return '';
        },
    }));

    // ─── /undo ────────────────────────────────────────────────────────────
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'undo', helpString: 'Undo the last move.',
        callback: async () => {
            const snap = getMoveSnapshot();
            if (!snap) { toastr.warning('되돌릴 작업이 없습니다.'); return ''; }
            const len = snap.blockEnd - snap.blockStart + 1;
            const undoTarget = snap.blockStart >= snap.target ? snap.target : snap.target + len;
            const result = await performBlockMove(snap.blockStart, snap.blockEnd, undoTarget);
            if (!result) return '';
            setMoveSnapshot(null);
            loadAndScrollTo(result.blockStart);
            return '';
        },
    }));

    // ─── /clip ────────────────────────────────────────────────────────────
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'clip', helpString: 'Copy messages, text, or selection to clipboard. Usage: /clip, /clip 2, /clip 2-5',
        unnamedArgumentList: [SlashCommandArgument.fromProps({ description: 'Message index, range, or literal text. Omit for selection/input/full chat.', typeList: [ARGUMENT_TYPE.STRING], isRequired: false })],
        callback: async (_a, value) => {
            const trimmed = String(value ?? '').trim();
            if (trimmed && !parseRange(trimmed)) {
                await copyText(stripReasoningBlocks(trimmed));
                return '';
            }
            if (!trimmed) {
                // 1) 화면에 드래그 선택(또는 최근 선택 캐시)이 있으면: 선택 텍스트 복사
                const sel = window.getSelection();
                const selText = sel?.toString().trim() || getLastChatSelection();
                if (selText) {
                    await copyText(stripReasoningBlocks(selText));
                    return '';
                }
                // 2) 인풋창에 글이 있으면: 인풋창 텍스트 복사
                const sendTa = document.getElementById('send_textarea');
                const sendVal = sendTa?.value?.trim();
                if (sendVal) {
                    await copyText(stripReasoningBlocks(sendVal));
                    return '';
                }
                // 3) 둘 다 비어있을 때만: 전체 채팅 복사
                await copyFullChat(text => stripText(stripReasoningBlocks(text)), getSearchableText);
                return '';
            }
            const chat = getChat(), idxs = parseRange(trimmed);
            if (!Array.isArray(chat)) return '';
            const ctx = SillyTavern.getContext(), lines = [];
            for (const idx of idxs) {
                const msg = chat[idx];
                if (!msg) continue;
                lines.push(`${msg.name || (msg.is_user ? ctx.name1 : ctx.name2)}: ${stripText(stripReasoningBlocks(getSearchableText(msg)))}`);
            }
            if (!lines.length) return '';
            await copyText(lines.join('\n\n\n'));
            return '';
        },
    }));

    // ─── /word ────────────────────────────────────────────────────────────
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'word', helpString: 'Count characters. Usage: /word, /word 2, /word 2-5',
        unnamedArgumentList: [SlashCommandArgument.fromProps({ description: 'Message index or range. Omit for full chat.', typeList: [ARGUMENT_TYPE.STRING], isRequired: false })],
        callback: (_a, value) => {
            const trimmed = String(value ?? '').trim();
            let withSpaces = 0, noSpaces = 0, words = 0;
            const addText = text => {
                withSpaces += text.length;
                noSpaces += text.replace(/\s/g, '').length;
                const w = text.trim();
                if (w) words += w.split(/\s+/).filter(Boolean).length;
            };
            if (trimmed && !parseRange(trimmed)) {
                addText(stripText(stripReasoningBlocks(trimmed)));
            } else {
                const chat = getChat();
                if (!Array.isArray(chat)) return '';
                const idxs = trimmed ? parseRange(trimmed) : chat.map((_, i) => i);
                for (const i of idxs) {
                    const msg = chat[i];
                    if (!msg) continue;
                    addText(stripText(stripReasoningBlocks(getSearchableText(msg))));
                }
            }
            toastr.info(`공백 포함: ${withSpaces.toLocaleString()}<br>공백 제외: ${noSpaces.toLocaleString()}<br>단어: ${words.toLocaleString()}`, '', { timeOut: 12000, escapeHtml: false });
            return '';
        },
    }));

    // ─── /slashie & /deleteSlashielocalStorage ─────────────────────────────
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'slashie',
        helpString: 'Open Slashie command list panel.',
        callback: () => {
            openSlashieCommandsPanel();
            return '';
        },
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'deleteSlashielocalStorage',
        aliases: ['deleteslashielocalstorage'],
        helpString: 'Delete all Slashie data in browser localStorage and reset settings to defaults.',
        callback: async () => {
            const ctx = SillyTavern.getContext();
            const message = '저장된 설정과 /hidden 핀 위치 등 Slashie의 localStorage 데이터를 모두 삭제하고 기본값으로 되돌릴까요?';
            let confirmed = false;
            if (ctx?.Popup?.show?.confirm) {
                const res = await ctx.Popup.show.confirm('Slashie 로컬 스토리지 초기화', message);
                confirmed = ctx.POPUP_RESULT ? res === ctx.POPUP_RESULT.AFFIRMATIVE : !!res;
            } else {
                confirmed = window.confirm(message);
            }
            if (!confirmed) return '';

            resetSlashieLocalStorage();
            resetStickyUI();
            closeEditModePanel();
            closePanel('ws-hidden-panel');
            closePanel('ws-convert-panel');
            document.body.classList.remove('ws-dell-active', 'ws-dell-range');
            refreshEnhancedDeleteObserver();
            document.getElementById('ws-restore-panel')?._wsRender?.();
            toastr.success('Slashie 로컬 스토리지를 초기화했습니다.', '', { timeOut: 3000 });
            return '';
        },
    }));
}

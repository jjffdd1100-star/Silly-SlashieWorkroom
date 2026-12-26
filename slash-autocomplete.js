// ─── slash-autocomplete.js ──────────────────────────────────────────────────
// 전역 슬래시 커맨드 인자 자동완성 강화 + 메시지 인덱스(#) 미리보기 enumProvider

import { SlashCommandAutoCompleteNameResult } from '/scripts/slash-commands/SlashCommandAutoCompleteNameResult.js';
import { SlashCommandEnumAutoCompleteOption } from '/scripts/slash-commands/SlashCommandEnumAutoCompleteOption.js';
import { SlashCommandEnumValue, enumTypes } from '/scripts/slash-commands/SlashCommandEnumValue.js';

import { getChat, getSearchableText } from './state.js';

export class OrderedSlashEnumValue extends SlashCommandEnumValue {
    /**
     * @param {string} value
     * @param {string|null} description
     * @param {string} type
     * @param {string} typeIcon
     * @param {((input:string)=>boolean)|null} matchProvider
     * @param {((input:string)=>string)|null} valueProvider
     * @param {boolean} makeSelectable
     * @param {number} sortPriority
     */
    constructor(
        value,
        description = null,
        type = enumTypes.number,
        typeIcon = '#',
        matchProvider = null,
        valueProvider = null,
        makeSelectable = false,
        sortPriority = 100
    ) {
        super(value, description, type, typeIcon, matchProvider, valueProvider, makeSelectable);
        this.sortPriority = sortPriority;
    }
}

class OrderedSlashEnumOption extends SlashCommandEnumAutoCompleteOption {
    constructor(cmd, enumValue) {
        super(cmd, enumValue);
        if (typeof enumValue?.sortPriority === 'number') {
            this.sortPriority = enumValue.sortPriority;
        }
    }
}

export function makeEnumVal(
    value,
    description = null,
    type = enumTypes.enum,
    typeIcon = '◊',
    sortPriority = null
) {
    if (typeof sortPriority === 'number') {
        return new OrderedSlashEnumValue(value, description, type, typeIcon, null, null, false, sortPriority);
    }
    return new SlashCommandEnumValue(value, description, type, typeIcon);
}

function buildMessagePreview(msg, ctx) {
    const role = msg?.is_system
        ? '시스템'
        : msg?.is_user
            ? (msg?.name || ctx?.name1 || 'User')
            : (msg?.name || ctx?.name2 || 'AI');
    const raw = getSearchableText(msg) || msg?.mes || '';
    const cleaned = String(raw)
        .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
        .replace(/<\/?(?:details|summary)\b[^>]*>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const snippet = cleaned.length > 68 ? `${cleaned.slice(0, 68)}…` : (cleaned || '(빈 메시지)');
    return `${role}: ${snippet}`;
}

function getActiveSwipeContextInput() {
    try {
        const el = document.activeElement;
        if (!el || typeof el.value !== 'string') return '';
        const pos = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
        const before = el.value.slice(0, pos);
        const lastToken = before.split(/\s+/).pop() || '';
        return lastToken;
    } catch {
        return '';
    }
}

/**
 * 채팅 메시지 번호(및 선택적 범위/스와이프) 자동완성 목록 생성기.
 * - /goto 1 입력 시 '1'이 포함된 메시지 1, 10, 11, 12, ... (21, 31...) 을 번호순 미리보기로 표시
 * - allowRange=true면 '1-5' 같은 범위 입력 중 '-' 뒤 끝번호도 자동완성
 */
export function createMessageEnumProvider({
    allowRange = false,
    allowSwipeDash = false,
    includeEndTarget = false,
} = {}) {
    return () => {
        const chat = getChat();
        if (!Array.isArray(chat) || chat.length === 0) return [];
        const ctx = typeof SillyTavern !== 'undefined' ? SillyTavern.getContext?.() : null;
        const activeToken = allowSwipeDash ? getActiveSwipeContextInput() : '';
        const swipeTokenMatch = allowSwipeDash ? activeToken.match(/^(\d+)-(\d*)$/) : null;

        // /difference 등에서 '21-' 처럼 특정 메시지의 스와이프 선택 중인 경우 해당 스와이프 목록 우선 제시
        if (swipeTokenMatch) {
            const msgIdx = parseInt(swipeTokenMatch[1], 10);
            const targetMsg = chat[msgIdx];
            if (targetMsg && Array.isArray(targetMsg.swipes) && targetMsg.swipes.length > 0) {
                const items = [];
                targetMsg.swipes.forEach((swipeText, sIdx) => {
                    const oneBased = String(sIdx + 1);
                    const fullVal = `${msgIdx}-${oneBased}`;
                    const cleaned = String(swipeText ?? '')
                        .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
                        .replace(/\s+/g, ' ')
                        .trim();
                    const snippet = cleaned.length > 64 ? `${cleaned.slice(0, 64)}…` : (cleaned || '(빈 스와이프)');
                    items.push(new OrderedSlashEnumValue(
                        fullVal,
                        `#${msgIdx} 스와이프 ${oneBased}/${targetMsg.swipes.length}: ${snippet}`,
                        enumTypes.number,
                        '#',
                        (input) => {
                            const s = String(input ?? '').trim();
                            if (!s) return true;
                            if (fullVal.startsWith(s)) return true;
                            const m = s.match(/^(\d+)-(\d*)$/);
                            if (!m || Number(m[1]) !== msgIdx) return false;
                            return !m[2] || oneBased.includes(m[2]);
                        },
                        null,
                        true,
                        sIdx
                    ));
                });
                return items;
            }
        }

        const results = [];
        for (let idx = 0; idx < chat.length; idx++) {
            const msg = chat[idx];
            if (!msg) continue;
            const strIdx = String(idx);
            const desc = buildMessagePreview(msg, ctx);

            const matchProvider = (input) => {
                const s = String(input ?? '').trim();
                if (!s) return true;
                if (allowRange) {
                    const rangeM = s.match(/^(\d+)-(\d*)$/);
                    if (rangeM) {
                        const startNum = parseInt(rangeM[1], 10);
                        const endPart = rangeM[2];
                        return idx >= startNum && (!endPart || strIdx.includes(endPart));
                    }
                }
                if (allowSwipeDash) {
                    const dashM = s.match(/^(\d+)-/);
                    if (dashM) return strIdx === dashM[1];
                }
                return strIdx.includes(s);
            };

            const valueProvider = allowRange
                ? (input) => {
                    const s = String(input ?? '').trim();
                    const rangeM = s.match(/^(\d+)-\d*$/);
                    return rangeM ? `${rangeM[1]}-${strIdx}` : strIdx;
                }
                : null;

            results.push(new OrderedSlashEnumValue(
                strIdx,
                desc,
                enumTypes.number,
                '#',
                matchProvider,
                valueProvider,
                Boolean(valueProvider),
                idx
            ));
        }

        if (includeEndTarget) {
            const endStr = String(chat.length);
            results.push(new OrderedSlashEnumValue(
                endStr,
                '채팅 맨 끝(마지막 메시지 뒤)으로 이동',
                enumTypes.number,
                '#',
                (input) => {
                    const s = String(input ?? '').trim();
                    return !s || endStr.includes(s);
                },
                null,
                false,
                chat.length
            ));
        }

        return results;
    };
}

/**
 * 모든 슬래시 커맨드(코어 + 확장) 입력 시 인자/메시지 번호 자동완성이
 * Ctrl+Space 없이도 자동으로 열리도록 전역 보강.
 */
export function initGlobalSlashAutoComplete() {
    if (typeof window === 'undefined' || window._wsSlashAutoCompletePatched) return;
    window._wsSlashAutoCompletePatched = true;

    const alreadyMapped = SlashCommandEnumAutoCompleteOption.valueToOptionMap?.some(
        entry => entry?.value === OrderedSlashEnumValue
    );
    if (!alreadyMapped && Array.isArray(SlashCommandEnumAutoCompleteOption.valueToOptionMap)) {
        SlashCommandEnumAutoCompleteOption.valueToOptionMap.unshift({
            value: OrderedSlashEnumValue,
            option: OrderedSlashEnumOption,
        });
    }

    const proto = SlashCommandAutoCompleteNameResult?.prototype;
    if (!proto || typeof proto.getSecondaryNameAt !== 'function') return;

    const origGetSecondaryNameAt = proto.getSecondaryNameAt;
    proto.getSecondaryNameAt = function patchedGetSecondaryNameAt(text, index, isSelect) {
        const res = origGetSecondaryNameAt.call(this, text, index, isSelect);
        if (res && Array.isArray(res.optionList) && res.optionList.length > 0) {
            const curVal = String(res.name ?? '');
            const justPickedExact = Boolean(isSelect) && curVal.length > 0 && res.optionList.some(
                opt => String(opt?.name ?? opt?.value ?? '') === curVal
            );
            if (!justPickedExact) {
                res.isRequired = true;
            }
        }
        return res;
    };
}

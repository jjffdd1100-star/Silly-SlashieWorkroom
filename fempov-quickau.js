// ─── fempov-quickau.js ───────────────────────────────────────────────────────
// /fempov — AnyPOV 설명/인사말을 FemPOV 시점으로 변환 후 /difference에서 검토·반영.
// /quickau — 캐릭터 설명·첫 번째 메시지를 원하는 AU나 설정 변경에 맞게 각색 후 검토·반영.

import { SlashCommandParser } from '/scripts/slash-commands/SlashCommandParser.js';
import { SlashCommand } from '/scripts/slash-commands/SlashCommand.js';
import { ARGUMENT_TYPE, SlashCommandArgument } from '/scripts/slash-commands/SlashCommandArgument.js';
import { SlashCommandEnumValue } from '/scripts/slash-commands/SlashCommandEnumValue.js';

import { parseRange } from './utils.js';
import { openDifferenceReviewQueue } from './difference.js';

// {{user}}/{{char}}는 전송 전 플레이스홀더로 보호했다가 응답 수신 후 복원.
const FEMPOV_USER_PLACEHOLDER = '@@USERNAME@@';
const FEMPOV_CHAR_PLACEHOLDER = '@@CHARNAME@@';
const protectMacros = text => text
    .replace(/\{\{user\}\}/gi, FEMPOV_USER_PLACEHOLDER)
    .replace(/\{\{char\}\}/gi, FEMPOV_CHAR_PLACEHOLDER);
const restoreMacros = text => text
    .split(FEMPOV_USER_PLACEHOLDER).join('{{user}}')
    .split(FEMPOV_CHAR_PLACEHOLDER).join('{{char}}');

const FEMPOV_MACRO_NOTE = `Note: the placeholders ${FEMPOV_USER_PLACEHOLDER} and ${FEMPOV_CHAR_PLACEHOLDER} represent the user's name and the character's name respectively — treat each grammatically as a person's name, and copy them through unchanged wherever they appear.`;

const FEMPOV_RULES = `Rules:
- This conversion is for a female user. The text may contain gender-neutral pronouns (they/their/them) referring to the user — convert these to she/her/hers.
- Beyond pronouns, make only the minimal edits needed where the surrounding context or wording specifically depends on gender (e.g. gendered nouns, idioms). Do not rewrite or rephrase anything else.
- If the text describes the character's sexual orientation as bisexual/pansexual (often written that way just to accommodate a player of any gender), and nothing else in the text strongly implies genuine attraction to multiple genders once converted to FemPOV, change that description to heterosexual instead. Leave it as-is if there's clear, independent evidence of actual bi/pansexuality.
- Preserve all original formatting exactly, including line breaks, markdown, punctuation, and any {{double-curly-brace}} placeholders.`;

// 단일 텍스트 변환용 시스템 프롬프트
function buildFempovSingleSystemPrompt(promptSubject) {
    return `You will be given a ${promptSubject} written from an AnyPOV (gender-neutral) perspective, using pronouns like "they/their/them" for the user. Rewrite it as FemPOV (female perspective).

${FEMPOV_MACRO_NOTE}

${FEMPOV_RULES}
- Output ONLY the converted text. No preamble, no explanation, no quotation marks around the output.`;
}

// 다중 섹션 파싱용 시스템 프롬프트
function buildFempovCombinedSystemPrompt(markers) {
    const markerList = markers.map(m => `"${m}"`).join(', ');
    return `You will be given one or more character sections (description and/or greetings), written from an AnyPOV (gender-neutral) perspective using pronouns like "they/their/them" for the user. Convert each to FemPOV (female perspective).

${FEMPOV_MACRO_NOTE}

${FEMPOV_RULES}
- The input is divided into sections, each starting with a line that is exactly one of these markers: ${markerList}. Only sections present in the input should appear in your output.
- Reproduce the exact same marker line(s) in your output, each immediately followed by that section's converted text and nothing else. Do not add any other text, headers, or explanation.`;
}

const FEMPOV_SECTION_DESC = '===FEMPOV_DESCRIPTION===';
const FEMPOV_SECTION_MSG = '===FEMPOV_FIRST_MESSAGE===';
const FEMPOV_SECTION_GREETING = n => `===FEMPOV_GREETING_${n}===`;

// 텍스트를 "마커\n내용" 형태로 이어붙임 — generateRaw에 보낼 하나의 prompt를 구성.
function buildFempovSections(sections) {
    return sections.map(s => `${s.marker}\n${protectMacros(s.text)}`).join('\n\n');
}

// 위 마커들을 기준으로 응답을 다시 섹션별로 나눔. 예상한 마커가 하나라도 누락되면 null(파싱 실패로 간주).
function parseFempovSections(raw, markers) {
    const found = markers
        .map(m => ({ m, idx: raw.indexOf(m) }))
        .filter(x => x.idx !== -1)
        .sort((a, b) => a.idx - b.idx);
    if (found.length < markers.length) return null;
    const result = {};
    for (let i = 0; i < found.length; i++) {
        const start = found[i].idx + found[i].m.length;
        const end = i + 1 < found.length ? found[i + 1].idx : raw.length;
        result[found[i].m] = raw.slice(start, end).trim();
    }
    return result;
}

// 검토 창에서 반영 버튼을 누르기 전까지 사용자가 다른 캐릭터로 전환하거나 생성 모드로 이동했을 때
// 엉뚱한 캐릭터 카드를 덮어쓰지 않도록 요청 시점의 대상 캐릭터 식별자를 스냅샷·검증함.
function captureFempovTargetOrigin(ctx) {
    const charId = ctx.characterId;
    const char = charId !== undefined ? ctx.characters?.[charId] : null;
    return {
        menuType: ctx.menuType,
        charId,
        charAvatar: char?.avatar ?? null,
    };
}

function verifyFempovTargetOrigin(origin) {
    const curCtx = SillyTavern.getContext();
    if (origin.menuType === 'create') {
        if (curCtx.menuType !== 'create') {
            toastr.error('캐릭터가 변경되어 취소했습니다.', '', { timeOut: 3500 });
            return null;
        }
        return curCtx;
    }
    if (curCtx.menuType === 'create') {
        toastr.error('캐릭터가 변경되어 취소했습니다.', '', { timeOut: 3500 });
        return null;
    }
    if (origin.charId !== undefined) {
        const curChar = curCtx.characters?.[curCtx.characterId];
        if (curCtx.characterId !== origin.charId
            || (origin.charAvatar && curChar?.avatar !== origin.charAvatar)) {
            toastr.error('캐릭터가 변경되어 취소했습니다.', '', { timeOut: 3500 });
            return null;
        }
    } else if (curCtx.characterId !== undefined) {
        toastr.error('캐릭터가 변경되어 취소했습니다.', '', { timeOut: 3500 });
        return null;
    }
    return curCtx;
}

function applyFempovTextareaField(selector, cachedEl, origin, fieldLabel, newText) {
    if (!verifyFempovTargetOrigin(origin)) return false;
    const liveEl = cachedEl?.isConnected ? cachedEl : document.querySelector(selector);
    if (!liveEl) {
        toastr.error(`${fieldLabel} 입력칸을 찾을 수 없습니다.`, '', { timeOut: 3000 });
        return false;
    }
    liveEl.value = newText;
    liveEl.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
}

async function applyFempovAltGreeting(origin, greetingNum, newText) {
    const curCtx = verifyFempovTargetOrigin(origin);
    if (!curCtx) return false;

    const idx = greetingNum - 1;
    if (origin.menuType === 'create') {
        const arr = curCtx.createCharacterData?.alternate_greetings;
        if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) {
            toastr.error(`대체 인사말 #${greetingNum}을 찾을 수 없습니다.`, '', { timeOut: 3000 });
            return false;
        }
        arr[idx] = newText;
    } else {
        const char = curCtx.characters?.[curCtx.characterId];
        const arr = char?.data?.alternate_greetings;
        if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) {
            toastr.error(`대체 인사말 #${greetingNum}을 찾을 수 없습니다.`, '', { timeOut: 3000 });
            return false;
        }
        arr[idx] = newText;
        if (Array.isArray(char.alternate_greetings) && idx < char.alternate_greetings.length) {
            char.alternate_greetings[idx] = newText;
        }
    }

    // 대체 인사말 편집 팝업이 현재 열려 있다면 해당 입력칸 DOM도 함께 동기화
    const liveAltTa = document.getElementById(`alternate_greeting_${idx}`);
    if (liveAltTa) {
        liveAltTa.value = newText;
        liveAltTa.dispatchEvent(new Event('input', { bubbles: true }));
    }

    if (origin.menuType !== 'create') {
        try {
            const stMod = await import('/script.js');
            if (typeof stMod?.saveCharacterDebounced === 'function') {
                stMod.saveCharacterDebounced();
            } else {
                document.getElementById('create_button')?.click();
            }
        } catch {
            document.getElementById('create_button')?.click();
        }
    }
    return true;
}

function makeFempovTextareaReviewItem({ label, applyLabel, selector, cachedEl, origin, before, after }) {
    return {
        label,
        applyLabel,
        before,
        after,
        onApply: (finalText) => applyFempovTextareaField(selector, cachedEl, origin, label, finalText),
    };
}

function makeFempovAltReviewItem({ n, before, after, origin }) {
    const label = `대체 인사말 #${n}`;
    return {
        label,
        applyLabel: `${label}에 반영`,
        before,
        after,
        onApply: (finalText) => applyFempovAltGreeting(origin, n, finalText),
    };
}

function fallbackFempovToSendInput(rawResult) {
    const sendTa = document.querySelector('#send_textarea');
    if (sendTa) {
        sendTa.value = restoreMacros(rawResult.trim());
        sendTa.dispatchEvent(new Event('input', { bubbles: true }));
        sendTa.focus();
    }
    toastr.warning('결과를 입력창으로 전송합니다.', '', { timeOut: 4000 });
}

async function runFempovGenerate(ctx, systemPrompt, prompt, cmdName = '/fempov') {
    let result;
    try {
        result = await ctx.generateRaw({ systemPrompt, prompt });
    } catch (err) {
        console.error(`[WS] ${cmdName} generateRaw failed:`, err);
        result = null;
    }
    if (!result || !result.trim()) {
        toastr.error('응답을 받지 못했습니다.', '', { timeOut: 4000 });
        return null;
    }
    return result;
}

// 대체 인사말은 팝업 DOM 대신 캐릭터 데이터(alternate_greetings)에서 직접 읽음
async function confirmFempovSend(ctx) {
    const bodyHtml = '<div style="text-align:center;">'
        + '<p style="margin:0;">연결된 API 로 내용을 전송합니다.</p>'
        + '</div>';
    if (ctx.Popup && ctx.POPUP_TYPE?.CONFIRM) {
        try {
            const popup = new ctx.Popup(bodyHtml, ctx.POPUP_TYPE.CONFIRM, '', { okButton: '확인', cancelButton: '취소' });
            const result = await popup.show();
            return ctx.POPUP_RESULT ? result === ctx.POPUP_RESULT.AFFIRMATIVE : !!result;
        } catch (err) {
            console.error('[WS] /fempov confirm popup failed:', err);
        }
    }
    if (ctx.Popup?.show?.confirm) {
        const result = await ctx.Popup.show.confirm('', '연결된 API 로 내용을 전송합니다.');
        return ctx.POPUP_RESULT ? result === ctx.POPUP_RESULT.AFFIRMATIVE : !!result;
    }
    return window.confirm('연결된 API 로 내용을 전송합니다.');
}

// 연결 프로필 선택 및 적용:
// 1) Connection Manager extensionSettings / DOM(#connection_profiles) / /profile-list 에서 프로필 목록 추출
// 2) 프로필이 존재하면 /buttons 로 [프로필 1, 2, ..., '취소'] 팝업을 띄워 선택받고 실제 /profile 전환 실행
// 3) 프로필이 없으면 기존 confirmFempovSend(확인 팝업)으로 안전하게 폴백
async function selectAndApplyConnectionProfile(ctx) {
    let profiles = [];

    // 1) SillyTavern Connection Manager extension settings (camelCase: connectionManager)
    const cm = ctx.extensionSettings?.connectionManager;
    if (cm && Array.isArray(cm.profiles)) {
        profiles.push(...cm.profiles.map(p => p?.name || p?.id).filter(Boolean));
    }

    // 2) DOM dropdown: #connection_profiles (ST Connection Manager UI)
    const select = document.getElementById('connection_profiles')
        || document.querySelector('select#connection_profiles, select[id*="connection_profile"]');
    if (select && select.options) {
        const selectProfiles = Array.from(select.options)
            .map(o => (o.text || o.value || '').trim())
            .filter(v => v && v !== '<None>' && v !== 'default');
        profiles.push(...selectProfiles);
    }

    // 3) /profile-list 슬래시 커맨드 fallback
    if (!profiles.length && typeof ctx.executeSlashCommandsWithOptions === 'function') {
        try {
            const listRes = await ctx.executeSlashCommandsWithOptions('/profile-list');
            const listRaw = Array.isArray(listRes) ? listRes : (listRes?.pipe ?? listRes);
            if (listRaw) {
                const parsed = typeof listRaw === 'string' ? (listRaw.trim() ? JSON.parse(listRaw) : []) : listRaw;
                if (Array.isArray(parsed)) profiles.push(...parsed.filter(Boolean));
            }
        } catch { }
    }

    profiles = Array.from(new Set(profiles)).filter(Boolean);

    // 연결 프로필 목록이 없으면 기존 전송 확인 팝업으로 안전하게 폴백
    if (!profiles.length || typeof ctx.executeSlashCommandsWithOptions !== 'function') {
        return await confirmFempovSend(ctx);
    }

    try {
        // SillyTavern 공식 /buttons: labels=[...] 형식
        const labelsStr = JSON.stringify(profiles);
        const choice = await ctx.executeSlashCommandsWithOptions(`/buttons labels=${labelsStr} "연결 프로필을 선택하세요"`);
        // executeSlashCommandsWithOptions returns SlashCommandClosureResult object; the clicked button label is in .pipe
        const raw = (choice && typeof choice === 'object') ? (choice.pipe ?? '') : choice;
        const chosen = String(raw ?? '').trim();
        if (!chosen || chosen === '취소' || chosen === 'cancel') {
            return false;
        }

        // 선택한 프로필로 실제 전환 (/profile await=true "<chosen>") — named arg는 unnamed arg 앞에 와야 함
        let switchedByCmd = false;
        if (typeof ctx.executeSlashCommandsWithOptions === 'function') {
            try {
                const escapedChosen = String(chosen).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
                await ctx.executeSlashCommandsWithOptions(`/profile await=true "${escapedChosen}"`);
                switchedByCmd = true;
            } catch (switchErr) {
                console.warn('[WS] /profile slash command fallback:', switchErr);
            }
        }

        if (select) {
            const opt = Array.from(select.options).find(o => (o.text || o.value) === chosen);
            const curOpt = select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;
            const curName = curOpt ? (curOpt.text || curOpt.value) : '';
            if (opt && (!switchedByCmd || (curName !== chosen && select.value !== opt.value))) {
                select.value = opt.value;
                select.dispatchEvent(new Event('change', { bubbles: true }));
            }
        }

        await new Promise(r => setTimeout(r, 150));
        return true;
    } catch (err) {
        console.warn('[WS] profile selection aborted or failed:', err);
        return false;
    }
}

function makeEnumValue(value, description) {
    const EnumClass = typeof SlashCommandEnumValue === 'function'
        ? SlashCommandEnumValue
        : SillyTavern?.getContext?.()?.SlashCommandEnumValue;
    return typeof EnumClass === 'function' ? new EnumClass(value, description) : value;
}

function parseFemPovArgs(rawValue) {
    const rawStr = Array.isArray(rawValue)
        ? rawValue.map(v => String(v ?? '').trim()).filter(Boolean).join(' ')
        : String(rawValue ?? '').trim();
    if (!rawStr) return { target: 'both', rangeStr: '' };
    const match = rawStr.match(/^(desc|grt|both)(?:\s+([\s\S]*))?$/i);
    if (match) {
        return {
            target: match[1].toLowerCase(),
            rangeStr: String(match[2] ?? '').trim(),
        };
    }
    return { target: null, rangeStr: rawStr };
}

function registerFempovCommand() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'fempov',
        helpString: 'Convert character description and/or greeting(s) to FemPOV. Usage: /fempov [desc|grt|both] [1|1-3]',
        unnamedArgumentList: [
            SlashCommandArgument.fromProps({
                description: 'Target: both (default), desc, or grt',
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: true,
                enumList: [
                    makeEnumValue('both', 'Description and first greeting (default)'),
                    makeEnumValue('desc', 'Description only'),
                    makeEnumValue('grt', 'First greeting only'),
                ],
            }),
            SlashCommandArgument.fromProps({
                description: 'Alt-greeting number or range from 1 (e.g. 1 or 1-3)',
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: false,
            }),
        ],
        splitUnnamedArgument: true,
        splitUnnamedArgumentCount: 1,
        callback: async (_a, value) => {
            const ctx = SillyTavern.getContext();
            if (typeof ctx.generateRaw !== 'function') {
                toastr.error('지원하지 않는 SillyTavern 버전입니다.', '', { timeOut: 4000 });
                return '';
            }

            const { target, rangeStr } = parseFemPovArgs(value);

            let altItems = [];
            if (rangeStr) {
                const idxs = parseRange(rangeStr);
                if (!idxs || idxs.some(n => n < 1)) {
                    toastr.warning('번호를 다시 확인해 주세요.', '', { timeOut: 3000 });
                    return '';
                }
                const char = ctx.characters?.[ctx.characterId];
                const greetings = ctx.menuType === 'create'
                    ? (ctx.createCharacterData?.alternate_greetings ?? [])
                    : (char?.data?.alternate_greetings ?? char?.alternate_greetings ?? []);
                altItems = idxs
                    .map(n => ({ n, text: greetings[n - 1] }))
                    .filter(({ text }) => text !== undefined && text !== null && String(text).trim());
                if (!altItems.length) {
                    toastr.warning('번호를 다시 확인해 주세요.', '', { timeOut: 3000 });
                    return '';
                }
            }

            const entries = [];
            const descTa = document.querySelector('#description_textarea');
            const msgTa = document.querySelector('#firstmessage_textarea');

            if (target === 'desc' || target === 'both') {
                const descText = descTa?.value ?? '';
                if (descText.trim()) {
                    entries.push({
                        kind: 'desc',
                        label: '캐릭터 설명',
                        applyLabel: '캐릭터 설명에 반영',
                        selector: '#description_textarea',
                        cachedEl: descTa,
                        marker: FEMPOV_SECTION_DESC,
                        promptSubject: 'character description',
                        text: descText,
                    });
                }
            }
            if (target === 'grt' || target === 'both') {
                const msgText = msgTa?.value ?? '';
                if (msgText.trim()) {
                    entries.push({
                        kind: 'grt',
                        label: '첫 번째 메시지',
                        applyLabel: '첫 번째 메시지에 반영',
                        selector: '#firstmessage_textarea',
                        cachedEl: msgTa,
                        marker: FEMPOV_SECTION_MSG,
                        promptSubject: 'character greeting message',
                        text: msgText,
                    });
                }
            }
            for (const { n, text } of altItems) {
                entries.push({
                    kind: 'alt',
                    n,
                    marker: FEMPOV_SECTION_GREETING(n),
                    promptSubject: 'character greeting message',
                    text,
                });
            }

            if (!entries.length) {
                toastr.warning('내용이 없습니다.', '', { timeOut: 3000 });
                return '';
            }

            const origin = captureFempovTargetOrigin(ctx);
            if (!(await selectAndApplyConnectionProfile(ctx))) return '';

            const buildReviewItem = (entry, afterText) => entry.kind === 'alt'
                ? makeFempovAltReviewItem({ n: entry.n, before: entry.text, after: afterText, origin })
                : makeFempovTextareaReviewItem({
                    label: entry.label,
                    applyLabel: entry.applyLabel,
                    selector: entry.selector,
                    cachedEl: entry.cachedEl,
                    origin,
                    before: entry.text,
                    after: afterText,
                });

            if (entries.length === 1) {
                const entry = entries[0];
                const result = await runFempovGenerate(
                    ctx,
                    buildFempovSingleSystemPrompt(entry.promptSubject),
                    protectMacros(entry.text),
                );
                if (!result) return '';
                openDifferenceReviewQueue([buildReviewItem(entry, restoreMacros(result.trim()))], { titlePrefix: 'FemPOV 결과 검토' });
                return '';
            }

            const markers = entries.map(e => e.marker);
            const systemPrompt = buildFempovCombinedSystemPrompt(markers);
            const result = await runFempovGenerate(ctx, systemPrompt, buildFempovSections(entries));
            if (!result) return '';

            const parsed = parseFempovSections(result, markers);
            if (!parsed) {
                fallbackFempovToSendInput(result);
                return '';
            }

            const reviewItems = entries
                .map(entry => {
                    const converted = parsed[entry.marker];
                    return converted !== undefined ? buildReviewItem(entry, restoreMacros(converted)) : null;
                })
                .filter(Boolean);
            if (!reviewItems.length) {
                toastr.error('응답을 받지 못했습니다.', '', { timeOut: 4000 });
                return '';
            }
            openDifferenceReviewQueue(reviewItems, { titlePrefix: 'FemPOV 결과 검토' });
            return '';
        },
    }));
}

// ─── /quickau ───────────────────────────────────────────────────────────────
// 캐릭터 설명 / 첫 번째 메시지를 사용자가 요청한 AU나 설정 변경에 맞게 유동적으로 각색한 뒤,
// /difference 순차 검토 창으로 비포/애프터를 확인하고 반영할 수 있게 함.
// /quickau [desc|grt|both] {string} (대상 생략 시 기본값 desc, 변경 내용 생략 시 입력 팝업)
const QUICKAU_MARKER_REQUEST = '===QUICKAU_CHANGE_REQUEST===';
const QUICKAU_MARKER_SOURCE = '===QUICKAU_SOURCE_TEXT===';
const QUICKAU_SECTION_DESC = '===QUICKAU_DESCRIPTION===';
const QUICKAU_SECTION_MSG = '===QUICKAU_FIRST_MESSAGE===';

const QUICKAU_FIELD_META = {
    desc: {
        label: '캐릭터 설명',
        applyLabel: '캐릭터 설명에 반영',
        selector: '#description_textarea',
        marker: QUICKAU_SECTION_DESC,
        promptSubject: 'character description',
    },
    grt: {
        label: '첫 번째 메시지',
        applyLabel: '첫 번째 메시지에 반영',
        selector: '#firstmessage_textarea',
        marker: QUICKAU_SECTION_MSG,
        promptSubject: 'opening greeting message',
    },
};

const QUICKAU_RULES = `Adaptation guidelines:
- Gauge the scope of the change flexibly from the user's request:
  * Subtle or targeted shifts (e.g., changing a bully into someone secretly harbouring a crush, shifting attitude/dynamics, tweaking a trope): preserve unaffected lore, setting, formatting, and details, while naturally rewriting motives, inner subtext, behavior, and dialogue lines that contradict the requested shift so no jarring remnants clash with it.
  * Broad AU, species, or universe overhauls (e.g., modern human into a male gumiho, historical/fantasy/mafia/sci-fi AU, major role reversal): reimagine setting, backstory, species/traits, attire, abilities, speech register, and opening scene details cohesively throughout the text so incompatible original-world elements do not leak through, while keeping the character's core charm/identity and bond with ${FEMPOV_USER_PLACEHOLDER}.
- Keep the original language, narrative POV, and tense unless the change request explicitly asks to change them.
- Preserve structural formatting and card conventions (headings, bullet lists, markdown/tags, quotation/action delimiters, paragraph rhythm) where compatible, along with any {{double-curly-brace}} placeholders.`;

function parseQuickAuArgs(rawValue) {
    const joined = Array.isArray(rawValue)
        ? rawValue.filter(v => v !== undefined && v !== null && String(v).trim() !== '').join(' ')
        : String(rawValue ?? '');
    const trimmed = joined.trim();
    if (!trimmed) return { target: 'desc', instruction: '' };
    const match = trimmed.match(/^(desc|grt|both)(?:\s+([\s\S]*))?$/i);
    if (!match) return { target: 'desc', instruction: trimmed };
    return { target: match[1].toLowerCase(), instruction: String(match[2] ?? '').trim() };
}

async function promptQuickAuInstruction(ctx, target) {
    const targetLabel = target === 'both'
        ? '캐릭터 설명 + 첫 번째 메시지'
        : QUICKAU_FIELD_META[target].label;
    await new Promise(r => setTimeout(r, 10));

    const headerHtml = '<div style="text-align:left;">'
        + '<div style="font-weight:600;margin-bottom:4px;">QuickAU 설정 변경 입력</div>'
        + `<div style="font-size:12px;opacity:0.8;">대상: ${targetLabel} · 원하는 AU 를 입력하세요.</div>`
        + '</div>';

    let result;
    if (typeof ctx.callGenericPopup === 'function' && ctx.POPUP_TYPE?.INPUT !== undefined) {
        result = await ctx.callGenericPopup(headerHtml, ctx.POPUP_TYPE.INPUT, '', {
            rows: 4,
        });
    } else if (ctx.Popup?.show?.input) {
        result = await ctx.Popup.show.input('QuickAU 설정 변경 입력', `대상: ${targetLabel}`, '');
    } else {
        result = window.prompt(`QuickAU 설정 변경 (${targetLabel}):`, '');
    }

    if (result === false || result === null || result === undefined) return null;
    const trimmed = String(result).trim();
    if (!trimmed) {
        toastr.warning('내용을 입력해 주세요.', '', { timeOut: 3000 });
        return null;
    }
    return trimmed;
}

function buildQuickAuSingleSystemPrompt(promptSubject) {
    return `You will be given a change request (${QUICKAU_MARKER_REQUEST}) and an original character ${promptSubject} (${QUICKAU_MARKER_SOURCE}). Rewrite the source text to fulfill the requested change/AU naturally.

${FEMPOV_MACRO_NOTE}

${QUICKAU_RULES}
- Output ONLY the rewritten text itself. Do NOT output section markers (${QUICKAU_MARKER_REQUEST}, ${QUICKAU_MARKER_SOURCE}), explanations, notes, or surrounding quotation marks.`;
}

function buildQuickAuCombinedSystemPrompt(markers) {
    const markerList = markers.map(m => `"${m}"`).join(', ');
    return `You will be given a change request (${QUICKAU_MARKER_REQUEST}) followed by a character's description and/or first message divided into sections. Adapt every provided section to fulfill the requested change/AU consistently.

${FEMPOV_MACRO_NOTE}

${QUICKAU_RULES}
- Ensure all rewritten sections remain mutually consistent with one another under the new setting/AU.
- The input text after ${QUICKAU_MARKER_REQUEST} is divided into sections starting with exact marker lines: ${markerList}. Only sections present in the input should appear in your output.
- Reproduce the exact same section marker line(s) in your output (${markerList}), each immediately followed by that section's rewritten text and nothing else. Do NOT echo ${QUICKAU_MARKER_REQUEST} or add extra commentary.`;
}

function registerQuickAuCommand() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'quickau',
        helpString: 'Rewrite character description or greeting for an AU. Usage: /quickau [desc|grt|both] [prompt]',
        unnamedArgumentList: [
            SlashCommandArgument.fromProps({
                description: 'Target: desc (default), grt, or both',
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: true,
                enumList: [
                    makeEnumValue('desc', 'Description only (default)'),
                    makeEnumValue('grt', 'First greeting only'),
                    makeEnumValue('both', 'Description and first greeting'),
                ],
            }),
            SlashCommandArgument.fromProps({
                description: 'AU prompt (omit to open input popup)',
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: false,
            }),
        ],
        splitUnnamedArgument: true,
        splitUnnamedArgumentCount: 1,
        callback: async (_a, value) => {
            const ctx = SillyTavern.getContext();
            if (typeof ctx.generateRaw !== 'function') {
                toastr.error('지원하지 않는 SillyTavern 버전입니다.', '', { timeOut: 4000 });
                return '';
            }

            const { target, instruction: initialInstruction } = parseQuickAuArgs(value);
            const targetKeys = target === 'both' ? ['desc', 'grt'] : [target];
            const activeEntries = targetKeys
                .map(key => {
                    const meta = QUICKAU_FIELD_META[key];
                    const el = document.querySelector(meta.selector);
                    return { key, meta, el, text: el?.value ?? '' };
                })
                .filter(item => item.text.trim().length > 0);

            if (!activeEntries.length) {
                toastr.warning('내용이 없습니다.', '', { timeOut: 3000 });
                return '';
            }

            const origin = captureFempovTargetOrigin(ctx);
            const instruction = initialInstruction || await promptQuickAuInstruction(ctx, target);
            if (!instruction) return '';

            if (!(await selectAndApplyConnectionProfile(ctx))) return '';

            const protectedReq = protectMacros(instruction);
            if (activeEntries.length === 1) {
                const entry = activeEntries[0];
                const systemPrompt = buildQuickAuSingleSystemPrompt(entry.meta.promptSubject);
                const prompt = `${QUICKAU_MARKER_REQUEST}\n${protectedReq}\n\n${QUICKAU_MARKER_SOURCE}\n${protectMacros(entry.text)}`;
                const result = await runFempovGenerate(ctx, systemPrompt, prompt, '/quickau');
                if (!result) return '';

                let singleOut = result;
                const srcIdx = singleOut.indexOf(QUICKAU_MARKER_SOURCE);
                if (srcIdx !== -1) singleOut = singleOut.slice(srcIdx + QUICKAU_MARKER_SOURCE.length);
                singleOut = singleOut.replace(/^\s*===QUICKAU_[A-Z_]+===\s*/i, '').trim();
                if (!singleOut) {
                    toastr.error('응답을 받지 못했습니다.', '', { timeOut: 4000 });
                    return '';
                }

                openDifferenceReviewQueue([makeFempovTextareaReviewItem({
                    label: entry.meta.label,
                    applyLabel: entry.meta.applyLabel,
                    selector: entry.meta.selector,
                    cachedEl: entry.el,
                    origin,
                    before: entry.text,
                    after: restoreMacros(singleOut),
                })], { titlePrefix: 'QuickAU 결과 검토' });
                return '';
            }

            const markers = activeEntries.map(e => e.meta.marker);
            const sectionsBody = buildFempovSections(activeEntries.map(e => ({ marker: e.meta.marker, text: e.text })));
            const prompt = `${QUICKAU_MARKER_REQUEST}\n${protectedReq}\n\n${sectionsBody}`;
            const systemPrompt = buildQuickAuCombinedSystemPrompt(markers);
            const result = await runFempovGenerate(ctx, systemPrompt, prompt, '/quickau');
            if (!result) return '';

            const parsed = parseFempovSections(result, markers);
            if (!parsed) {
                fallbackFempovToSendInput(result);
                return '';
            }

            const reviewItems = activeEntries
                .map(entry => {
                    const converted = parsed[entry.meta.marker];
                    if (converted === undefined) return null;
                    return makeFempovTextareaReviewItem({
                        label: entry.meta.label,
                        applyLabel: entry.meta.applyLabel,
                        selector: entry.meta.selector,
                        cachedEl: entry.el,
                        origin,
                        before: entry.text,
                        after: restoreMacros(converted),
                    });
                })
                .filter(Boolean);
            if (!reviewItems.length) {
                toastr.error('응답을 받지 못했습니다.', '', { timeOut: 4000 });
                return '';
            }

            openDifferenceReviewQueue(reviewItems, { titlePrefix: 'QuickAU 결과 검토' });
            return '';
        },
    }));
}

export function registerFempovQuickAuCommands() {
    registerFempovCommand();
    registerQuickAuCommand();
}

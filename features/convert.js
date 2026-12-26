// ─── convert.js ───────────────────────────────────────────────────────────────
// /convert — 단위(키/길이/무게/온도/속도/부피)·나이(별자리/띠)·D-day·환율($/£) 변환기 패널.

import { SlashCommandParser } from '/scripts/slash-commands/SlashCommandParser.js';
import { SlashCommand } from '/scripts/slash-commands/SlashCommand.js';

import { wsSettings, saveWsSettings } from '../core/state.js';
import { createPanel, getPanelBody, closePanel } from '../core/panel-ui.js';

// 단위 정의 (첫 번째 키 = 기본 왼쪽 입력 단위)
const WS_UNIT_DEFS = {
    weight: {
        units: {
            lbs: { label: 'lbs', toBase: v => v * 0.45359237, fromBase: v => v / 0.45359237 },
            kg: { label: 'kg', toBase: v => v, fromBase: v => v },
        }
    },
    length: {
        units: {
            in: { label: 'in', toBase: v => v * 2.54, fromBase: v => v / 2.54 },
            cm: { label: 'cm', toBase: v => v, fromBase: v => v },
        }
    },
    temp: {
        units: {
            f: { label: '°F', toBase: v => (v - 32) * 5 / 9, fromBase: v => v * 9 / 5 + 32 },
            c: { label: '°C', toBase: v => v, fromBase: v => v },
        }
    },
    speed: {
        units: {
            mph: { label: 'mph', toBase: v => v * 1.609344, fromBase: v => v / 1.609344 },
            kmh: { label: 'km/h', toBase: v => v, fromBase: v => v },
        }
    },
    volume: {
        units: {
            floz: { label: 'fl oz', toBase: v => v * 29.5735295625, fromBase: v => v / 29.5735295625 },
            ml: { label: 'ml', toBase: v => v, fromBase: v => v },
            l: { label: 'L', toBase: v => v * 1000, fromBase: v => v / 1000 },
            gal: { label: 'gal', toBase: v => v * 3785.411784, fromBase: v => v / 3785.411784 },
        }
    },
};

// $, £ 탭 — 사용자 고정 환율 (localStorage 저장)
const CURRENCY_DEFS = {
    usd: { symbol: '$', code: 'USD', rateKey: 'usdKrwRate', defaultRate: 1420 },
    gbp: { symbol: '£', code: 'GBP', rateKey: 'gbpKrwRate', defaultRate: 1950 },
};

function formatNum(n) {
    if (!isFinite(n)) return '';
    return (Math.round(n * 100) / 100).toString();
}

// 한글 숫자 읽기 (4자리 만 단위 그룹)
function koreanNumberWords(numIn) {
    let num = Math.floor(Math.abs(numIn));
    if (!isFinite(num)) return '';
    if (num === 0) return '영';
    const digits = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
    const smallUnits = ['', '십', '백', '천'];
    const bigUnits = ['', '만', '억', '조', '경', '해', '자', '양'];
    const groups = [];
    while (num > 0) { groups.push(num % 10000); num = Math.floor(num / 10000); }
    if (groups.length > bigUnits.length) return Math.floor(Math.abs(numIn)).toLocaleString();
    const parts = [];
    for (let i = groups.length - 1; i >= 0; i--) {
        const g = groups[i];
        if (g === 0) continue;
        let groupStr = '';
        for (let j = 3; j >= 0; j--) {
            const d = Math.floor(g / Math.pow(10, j)) % 10;
            if (d === 0) continue;
            groupStr += (d === 1 && j > 0 ? '' : digits[d]) + smallUnits[j];
        }
        parts.push(groupStr + bigUnits[i]);
    }
    return parts.join(' ');
}

// 영어 숫자 읽기(seven hundred forty million 스타일) — 3자리(천 단위)씩 끊어서 처리.
function englishNumberWords(numIn) {
    let num = Math.floor(Math.abs(numIn));
    if (!isFinite(num)) return '';
    if (num === 0) return 'zero';
    const ones = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
        'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
    const scales = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion', 'quintillion'];
    function threeDigits(n) {
        let s = '';
        if (n >= 100) { s += ones[Math.floor(n / 100)] + ' hundred'; n %= 100; if (n) s += ' '; }
        if (n >= 20) { s += tens[Math.floor(n / 10)]; if (n % 10) s += '-' + ones[n % 10]; }
        else if (n > 0) { s += ones[n]; }
        return s;
    }
    const groups = [];
    while (num > 0) { groups.push(num % 1000); num = Math.floor(num / 1000); }
    if (groups.length > scales.length) return Math.floor(Math.abs(numIn)).toLocaleString();
    const parts = [];
    for (let i = groups.length - 1; i >= 0; i--) {
        if (groups[i] === 0) continue;
        parts.push(threeDigits(groups[i]) + (scales[i] ? ' ' + scales[i] : ''));
    }
    return parts.join(' ');
}

export function registerConvertCommand() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'convert', helpString: 'Open unit converter panel.',
        callback: () => {
            const PANEL_ID = 'ws-convert-panel';
            if (document.getElementById(PANEL_ID)) { closePanel(PANEL_ID); return ''; }
            const panel = createPanel(PANEL_ID), body = getPanelBody(panel);
            body.style.textAlign = 'center'; // 전체 중앙정렬

            const title = document.createElement('div');
            title.style.cssText = 'font-weight:600;margin-bottom:10px;display:flex;align-items:center;justify-content:center;font-size:13px;letter-spacing:-0.2px;';
            title.innerHTML = '<span><i class="fa-solid fa-pen-ruler" style="margin-right:6px;color:var(--SmartThemeQuoteColor, var(--ws-text2));"></i>단위 변환기</span>';
            body.appendChild(title);

            // 카테고리 탭 — 키 | 길이 | 무게 | 온도 | 속도 | 부피 | 나이 | D-day | $ | £
            const tabRow = document.createElement('div'); tabRow.style.cssText = 'display:flex;justify-content:center;gap:3px;margin-bottom:12px;flex-wrap:wrap;';
            body.appendChild(tabRow);

            const content = document.createElement('div');
            body.appendChild(content);

            const CATS = [
                { key: 'height', label: '키' }, { key: 'length', label: '길이' }, { key: 'weight', label: '무게' },
                { key: 'temp', label: '온도' }, { key: 'speed', label: '속도' }, { key: 'volume', label: '부피' },
                { key: 'age', label: '나이' }, { key: 'dday', label: 'D-day' }, { key: 'usd', label: '$' }, { key: 'gbp', label: '£' },
            ];
            // 탭을 오가도 패널을 닫기 전까지는 입력 상태가 남아있게 — 카테고리별 스냅샷
            const catState = {};

            function numInput(width) {
                const i = document.createElement('input'); i.type = 'text'; i.inputMode = 'decimal';
                i.autocomplete = 'off'; i.autocorrect = 'off'; i.autocapitalize = 'off'; i.spellcheck = false;
                i.style.cssText = `width:${width}px;height:26px;line-height:26px;box-sizing:border-box;padding:0 6px;font-size:13px;border:1px solid var(--ws-border) !important;border-radius:6px;background:var(--ws-panel2);color:var(--ws-text);outline:none;text-align:right;`;
                return i;
            }
            function unitSelect(defs, selected) {
                const s = document.createElement('select');
                s.style.cssText = 'padding:5px 6px;font-size:12px;border:1px solid var(--ws-border) !important;border-radius:6px;background:var(--ws-panel2);color:var(--ws-text);outline:none;';
                Object.entries(defs).forEach(([key, def]) => {
                    const o = document.createElement('option'); o.value = key; o.textContent = def.label;
                    if (key === selected) o.selected = true;
                    s.appendChild(o);
                });
                return s;
            }
            // 단위가 하나로 고정인 카테고리(무게/길이/온도/속도)용 — 드롭다운 대신 그냥 라벨
            function unitLabel(text) {
                const s = document.createElement('span'); s.textContent = text;
                s.style.cssText = 'color:var(--ws-text2);flex-shrink:0;font-size:12px;';
                return s;
            }
            // 양방향 아이콘
            function arrowSpan() {
                const s = document.createElement('span'); s.innerHTML = '<i class="fa-solid fa-right-left"></i>';
                s.style.cssText = 'color:var(--ws-text2);flex-shrink:0;font-size:13px;margin:0 4px;';
                return s;
            }
            function clearButton() {
                const b = document.createElement('button'); b.className = 'ws-btn'; b.title = '입력값 지우기';
                b.innerHTML = '<i class="fa-solid fa-arrow-rotate-left"></i>';
                b.style.cssText = 'padding:5px 10px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;';
                return b;
            }
            function wordsLine(maxWidth) {
                const d = document.createElement('div');
                d.style.cssText = `font-size:9px;color:var(--SmartThemeQuoteColor, var(--ws-text2));max-width:${maxWidth}px;` +
                    'text-align:center;line-height:1.3;min-height:1.1em;margin-top:2px;word-break:keep-all;';
                return d;
            }

            // ── 무게/길이/온도/속도 — 단위 두 개 고정, 양쪽 다 입력 가능(양방향 계산) ──
            function renderFixedPair(catKey) {
                const cat = WS_UNIT_DEFS[catKey];
                const keys = Object.keys(cat.units);
                const fromDef = cat.units[keys[0]], toDef = cat.units[keys[1]];
                content.innerHTML = '';
                const row = document.createElement('div'); row.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;';
                content.appendChild(row);
                const saved = catState[catKey] || {};

                const leftInput = numInput(56), leftLbl = unitLabel(fromDef.label);
                const arrow = arrowSpan();
                const rightInput = numInput(56), rightLbl = unitLabel(toDef.label);
                const clearBtn = clearButton();
                row.appendChild(leftInput); row.appendChild(leftLbl); row.appendChild(arrow);
                row.appendChild(rightInput); row.appendChild(rightLbl); row.appendChild(clearBtn);

                let updating = false, lastSide = saved.lastSide || 'left';
                function persist() { catState[catKey] = { leftVal: leftInput.value, rightVal: rightInput.value, lastSide }; }
                function fromLeft() {
                    const v = parseFloat(leftInput.value);
                    updating = true;
                    rightInput.value = isNaN(v) ? '' : formatNum(toDef.fromBase(fromDef.toBase(v)));
                    updating = false; persist();
                }
                function fromRight() {
                    const v = parseFloat(rightInput.value);
                    updating = true;
                    leftInput.value = isNaN(v) ? '' : formatNum(fromDef.fromBase(toDef.toBase(v)));
                    updating = false; persist();
                }
                leftInput.addEventListener('input', () => { lastSide = 'left'; if (!updating) fromLeft(); });
                rightInput.addEventListener('input', () => { lastSide = 'right'; if (!updating) fromRight(); });
                clearBtn.addEventListener('click', () => { leftInput.value = ''; rightInput.value = ''; persist(); leftInput.focus(); });

                if (saved.lastSide === 'right' && saved.rightVal) { lastSide = 'right'; rightInput.value = saved.rightVal; fromRight(); }
                else if (saved.leftVal) { lastSide = 'left'; leftInput.value = saved.leftVal; fromLeft(); }
                else if (saved.rightVal) { lastSide = 'right'; rightInput.value = saved.rightVal; fromRight(); }
            }

            // ── 부피 — 단위 4개라 드롭다운 유지, 양쪽 다 입력 가능(마지막으로 건드린 쪽 기준 재계산) ──
            function renderStandard(catKey) {
                const cat = WS_UNIT_DEFS[catKey];
                content.innerHTML = '';
                const row = document.createElement('div'); row.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;';
                content.appendChild(row);
                const keys = Object.keys(cat.units);
                const saved = catState[catKey] || {};

                const leftInput = numInput(56);
                const fromSel = unitSelect(cat.units, saved.fromUnit ?? keys[0]); // 미국 단위가 항상 왼쪽 디폴트
                const arrow = arrowSpan();
                const rightInput = numInput(56);
                const toSel = unitSelect(cat.units, saved.toUnit ?? keys[1] ?? keys[0]);
                const clearBtn = clearButton();
                row.appendChild(leftInput); row.appendChild(fromSel); row.appendChild(arrow);
                row.appendChild(rightInput); row.appendChild(toSel); row.appendChild(clearBtn);

                let updating = false, lastSide = saved.lastSide || 'left';
                function persist() { catState[catKey] = { leftVal: leftInput.value, rightVal: rightInput.value, fromUnit: fromSel.value, toUnit: toSel.value, lastSide }; }
                function fromLeft() {
                    const v = parseFloat(leftInput.value);
                    const fromDef = cat.units[fromSel.value], toDef = cat.units[toSel.value];
                    updating = true;
                    rightInput.value = isNaN(v) ? '' : formatNum(toDef.fromBase(fromDef.toBase(v)));
                    updating = false; persist();
                }
                function fromRight() {
                    const v = parseFloat(rightInput.value);
                    const fromDef = cat.units[fromSel.value], toDef = cat.units[toSel.value];
                    updating = true;
                    leftInput.value = isNaN(v) ? '' : formatNum(fromDef.fromBase(toDef.toBase(v)));
                    updating = false; persist();
                }
                leftInput.addEventListener('input', () => { lastSide = 'left'; if (!updating) fromLeft(); });
                rightInput.addEventListener('input', () => { lastSide = 'right'; if (!updating) fromRight(); });
                fromSel.addEventListener('change', () => { lastSide === 'left' ? fromLeft() : fromRight(); });
                toSel.addEventListener('change', () => { lastSide === 'left' ? fromLeft() : fromRight(); });
                clearBtn.addEventListener('click', () => { leftInput.value = ''; rightInput.value = ''; persist(); leftInput.focus(); });

                if (saved.lastSide === 'right' && saved.rightVal) { lastSide = 'right'; rightInput.value = saved.rightVal; fromRight(); }
                else if (saved.leftVal) { lastSide = 'left'; leftInput.value = saved.leftVal; fromLeft(); }
                else if (saved.rightVal) { lastSide = 'right'; rightInput.value = saved.rightVal; fromRight(); }
            }

            // ── 키 — ft+in ↔ cm, 셋 다 입력 가능(양방향) ──
            function renderHeight() {
                content.innerHTML = '';
                const saved = catState.height || {};
                const row = document.createElement('div'); row.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;';
                content.appendChild(row);

                const ft = numInput(34), inch = numInput(38);
                const ftLbl = document.createElement('span'); ftLbl.textContent = "'"; ftLbl.style.color = 'var(--ws-text2)';
                const inLbl = document.createElement('span'); inLbl.textContent = '"'; inLbl.style.color = 'var(--ws-text2)';
                const arrow = arrowSpan();
                const cm = numInput(56), cmLbl = unitLabel('cm');
                const clearBtn = clearButton();
                row.appendChild(ft); row.appendChild(ftLbl); row.appendChild(inch); row.appendChild(inLbl);
                row.appendChild(arrow); row.appendChild(cm); row.appendChild(cmLbl); row.appendChild(clearBtn);

                let updating = false, lastSide = saved.lastSide || 'ftin';
                function persist() { catState.height = { ftVal: ft.value, inVal: inch.value, cmVal: cm.value, lastSide }; }
                function fromFtIn() {
                    const f = parseFloat(ft.value) || 0, i = parseFloat(inch.value) || 0;
                    updating = true;
                    cm.value = (!ft.value && !inch.value) ? '' : formatNum((f * 12 + i) * 2.54);
                    updating = false; persist();
                }
                function fromCm() {
                    const v = parseFloat(cm.value);
                    updating = true;
                    if (isNaN(v)) { ft.value = ''; inch.value = ''; }
                    else {
                        const totalIn = v / 2.54;
                        let f = Math.floor(totalIn / 12), i = Math.round((totalIn - f * 12) * 100) / 100;
                        if (i >= 12) { f += 1; i -= 12; }
                        ft.value = f; inch.value = i.toFixed(2);
                    }
                    updating = false; persist();
                }
                ft.addEventListener('input', () => { lastSide = 'ftin'; if (!updating) fromFtIn(); });
                inch.addEventListener('input', () => { lastSide = 'ftin'; if (!updating) fromFtIn(); });
                cm.addEventListener('input', () => { lastSide = 'cm'; if (!updating) fromCm(); });
                clearBtn.addEventListener('click', () => { ft.value = ''; inch.value = ''; cm.value = ''; persist(); ft.focus(); });

                if (saved.lastSide === 'cm' && saved.cmVal) { lastSide = 'cm'; cm.value = saved.cmVal; fromCm(); }
                else if (saved.ftVal || saved.inVal) { lastSide = 'ftin'; ft.value = saved.ftVal || ''; inch.value = saved.inVal || ''; fromFtIn(); }
                else if (saved.cmVal) { lastSide = 'cm'; cm.value = saved.cmVal; fromCm(); }
            }

            // ── $ / £ — 원화 환율(사용자 입력, 로컬 저장) 양방향 + 한글/영어 숫자 읽기 ──
            function renderCurrency(catKey) {
                const def = CURRENCY_DEFS[catKey];
                content.innerHTML = '';
                const saved = catState[catKey] || {};
                const wrap = document.createElement('div'); wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:10px;';
                content.appendChild(wrap);

                // 환율 입력 줄 — 아주 작은 글씨, 사용자가 직접 값 조정, 로컬 저장(wsSettings).
                // 계산 영역보다 위에 둠.
                const rateRow = document.createElement('div'); rateRow.style.cssText = 'font-size:10px;color:var(--ws-text2);display:flex;align-items:center;gap:4px;';
                const rateLbl1 = document.createElement('span'); rateLbl1.textContent = `1 ${def.code} =`;
                const rateInput = document.createElement('input'); rateInput.type = 'text'; rateInput.inputMode = 'decimal';
                rateInput.style.cssText = 'width:56px;height:18px;line-height:18px;box-sizing:border-box;padding:0 4px;font-size:10px;border:1px solid var(--ws-border) !important;border-radius:4px;background:var(--ws-panel2);color:var(--ws-text);outline:none;text-align:right;';
                rateInput.value = wsSettings[def.rateKey] ?? def.defaultRate;
                const rateLbl2 = document.createElement('span'); rateLbl2.textContent = 'KRW';
                rateRow.appendChild(rateLbl1); rateRow.appendChild(rateInput); rateRow.appendChild(rateLbl2);
                wrap.appendChild(rateRow);

                const row = document.createElement('div'); row.style.cssText = 'display:flex;align-items:flex-start;justify-content:center;gap:8px;flex-wrap:wrap;';
                wrap.appendChild(row);

                const leftCol = document.createElement('div'); leftCol.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:3px;';
                const leftInput = numInput(72), leftLbl = unitLabel(`${def.symbol} ${def.code}`);
                const leftWords = wordsLine(120);
                leftCol.appendChild(leftInput); leftCol.appendChild(leftLbl); leftCol.appendChild(leftWords);

                const arrow = arrowSpan(); arrow.style.marginTop = '9px';

                const rightCol = document.createElement('div'); rightCol.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:3px;';
                const rightInput = numInput(82), rightLbl = unitLabel('₩ KRW');
                const rightWords = wordsLine(140);
                rightCol.appendChild(rightInput); rightCol.appendChild(rightLbl); rightCol.appendChild(rightWords);

                const clearBtn = clearButton(); clearBtn.style.marginTop = '2px';
                row.appendChild(leftCol); row.appendChild(arrow); row.appendChild(rightCol); row.appendChild(clearBtn);

                let updating = false, lastSide = saved.lastSide || 'left';
                function persist() { catState[catKey] = { leftVal: leftInput.value, rightVal: rightInput.value, lastSide }; }
                function currentRate() { return parseFloat(rateInput.value) || def.defaultRate; }
                function fromLeft() {
                    const v = parseFloat(leftInput.value), rate = currentRate();
                    if (isNaN(v)) { updating = true; rightInput.value = ''; updating = false; leftWords.textContent = ''; rightWords.textContent = ''; persist(); return; }
                    updating = true; rightInput.value = formatNum(v * rate); updating = false;
                    leftWords.textContent = englishNumberWords(v);
                    rightWords.textContent = koreanNumberWords(parseFloat(rightInput.value) || 0) + '원';
                    persist();
                }
                function fromRight() {
                    const v = parseFloat(rightInput.value), rate = currentRate();
                    if (isNaN(v)) { updating = true; leftInput.value = ''; updating = false; leftWords.textContent = ''; rightWords.textContent = ''; persist(); return; }
                    updating = true; leftInput.value = formatNum(v / rate); updating = false;
                    rightWords.textContent = koreanNumberWords(v) + '원';
                    leftWords.textContent = englishNumberWords(parseFloat(leftInput.value) || 0);
                    persist();
                }
                leftInput.addEventListener('input', () => { lastSide = 'left'; if (!updating) fromLeft(); });
                rightInput.addEventListener('input', () => { lastSide = 'right'; if (!updating) fromRight(); });
                rateInput.addEventListener('input', () => {
                    const r = parseFloat(rateInput.value);
                    if (!isNaN(r) && r > 0) { wsSettings[def.rateKey] = r; saveWsSettings(); }
                    if (lastSide === 'left') fromLeft(); else fromRight();
                });
                clearBtn.addEventListener('click', () => {
                    leftInput.value = ''; rightInput.value = ''; leftWords.textContent = ''; rightWords.textContent = ''; persist(); leftInput.focus();
                });

                if (saved.lastSide === 'right' && saved.rightVal) { lastSide = 'right'; rightInput.value = saved.rightVal; fromRight(); }
                else if (saved.leftVal) { lastSide = 'left'; leftInput.value = saved.leftVal; fromLeft(); }
                else if (saved.rightVal) { lastSide = 'right'; rightInput.value = saved.rightVal; fromRight(); }
            }

            function dateInputBox() {
                const i = document.createElement('input');
                i.type = 'date';
                i.style.cssText = 'height:28px;line-height:28px;box-sizing:border-box;padding:0 6px;font-size:12px;border:1px solid rgba(0,0,0,0.28) !important;border-radius:6px;background:#fff;outline:none;color:#111;';
                return i;
            }
            function parseIsoDate(str) {
                const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str ?? '').trim());
                if (!m) return null;
                const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
                const dt = new Date(Date.UTC(y, mo - 1, d));
                if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
                return { y, m: mo, d };
            }
            function formatIsoDate(y, m, d) {
                return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            }
            function todayIsoString() {
                const now = new Date();
                return formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
            }

            // ── 나이 — 생년월일 입력 → 만 나이 / 한국식 나이 계산 ──
            function renderAge() {
                content.innerHTML = '';
                const saved = catState.age || {};
                const wrap = document.createElement('div');
                wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:10px;width:100%;';
                content.appendChild(wrap);

                const inputRow = document.createElement('div');
                inputRow.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;';
                wrap.appendChild(inputRow);

                const lbl = document.createElement('span');
                lbl.textContent = '생년월일';
                lbl.style.cssText = 'font-size:12px;color:var(--ws-text2);';

                const dateInput = dateInputBox();
                dateInput.style.padding = '0 8px';
                dateInput.style.fontSize = '13px';

                const clearBtn = clearButton();
                clearBtn.style.padding = '4px 8px';
                inputRow.appendChild(lbl);
                inputRow.appendChild(dateInput);
                inputRow.appendChild(clearBtn);

                const resultBox = document.createElement('div');
                resultBox.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:2px;';
                wrap.appendChild(resultBox);

                const primaryAge = document.createElement('div');
                primaryAge.style.cssText = 'font-size:16px;font-weight:700;color:var(--SmartThemeQuoteColor, currentColor);min-height:24px;';
                resultBox.appendChild(primaryAge);

                const detailLine = document.createElement('div');
                detailLine.style.cssText = 'font-size:11.5px;color:var(--ws-text2);min-height:16px;';
                resultBox.appendChild(detailLine);

                function calculate() {
                    const val = dateInput.value;
                    catState.age = { dateStr: val };
                    if (!val) {
                        primaryAge.textContent = '생일을 선택하거나 입력하세요';
                        primaryAge.style.fontSize = '12px';
                        primaryAge.style.fontWeight = 'normal';
                        primaryAge.style.opacity = '0.6';
                        detailLine.textContent = '';
                        return;
                    }
                    primaryAge.style.fontSize = '16px';
                    primaryAge.style.fontWeight = '700';
                    primaryAge.style.opacity = '1';

                    const parsed = parseIsoDate(val);
                    if (!parsed) {
                        primaryAge.textContent = '올바른 날짜를 입력하세요';
                        detailLine.textContent = '';
                        return;
                    }
                    const { y, m, d } = parsed;

                    const today = new Date();
                    const cy = today.getFullYear();
                    const cm = today.getMonth() + 1;
                    const cd = today.getDate();

                    const bdayPassed = (cm > m) || (cm === m && cd >= d);
                    const manAge = cy - y - (bdayPassed ? 0 : 1);
                    const koreanAge = cy - y + 1; // 전통 한국식 세는나이

                    primaryAge.textContent = `${koreanAge}세 (만 ${manAge}세)`;

                    // 띠 계산
                    const animals = ['원숭이', '닭', '개', '돼지', '쥐', '소', '호랑이', '토끼', '용', '뱀', '말', '양'];
                    const animal = animals[((y % 12) + 12) % 12];

                    // 별자리 계산
                    const zodiacs = [
                        { name: '염소자리 (Capricorn)', m: 1, d: 19 },
                        { name: '물병자리 (Aquarius)', m: 2, d: 18 },
                        { name: '물고기자리 (Pisces)', m: 3, d: 20 },
                        { name: '양자리 (Aries)', m: 4, d: 19 },
                        { name: '황소자리 (Taurus)', m: 5, d: 20 },
                        { name: '쌍둥이자리 (Gemini)', m: 6, d: 21 },
                        { name: '게자리 (Cancer)', m: 7, d: 22 },
                        { name: '사자자리 (Leo)', m: 8, d: 22 },
                        { name: '처녀자리 (Virgo)', m: 9, d: 23 },
                        { name: '천칭자리 (Libra)', m: 10, d: 22 },
                        { name: '전갈자리 (Scorpio)', m: 11, d: 22 },
                        { name: '사수자리 (Sagittarius)', m: 12, d: 24 },
                        { name: '염소자리 (Capricorn)', m: 12, d: 31 }
                    ];
                    let zodiac = '염소자리 (Capricorn)';
                    for (const z of zodiacs) {
                        if (m < z.m || (m === z.m && d <= z.d)) { zodiac = z.name; break; }
                    }

                    // 다음 생일 D-day 계산 (DST 오차 방지 UTC 자정 기준, 윤년 2/29 생일 처리)
                    const isLeapYear = yr => (yr % 4 === 0 && yr % 100 !== 0) || (yr % 400 === 0);
                    let nextYear = cy;
                    if (m === 2 && d === 29) {
                        if (cm > 2 || (cm === 2 && (isLeapYear(cy) ? cd > 29 : true))) {
                            nextYear += 1;
                        }
                        while (!isLeapYear(nextYear)) nextYear += 1;
                    } else if (cm > m || (cm === m && cd > d)) {
                        nextYear += 1;
                    }
                    const oneDay = 24 * 60 * 60 * 1000;
                    const diffDays = Math.round((Date.UTC(nextYear, m - 1, d) - Date.UTC(cy, cm - 1, cd)) / oneDay);
                    const dDayStr = (cm === m && cd === d) ? '오늘 생일 🎂' : `생일 D-${diffDays}`;

                    detailLine.textContent = `${animal}띠 · ${zodiac} · ${dDayStr}`;
                }

                dateInput.addEventListener('input', calculate);
                dateInput.addEventListener('change', calculate);
                clearBtn.addEventListener('click', () => {
                    dateInput.value = '';
                    catState.age = { dateStr: '' };
                    calculate();
                    dateInput.focus();
                });

                if (saved.dateStr) {
                    dateInput.value = saved.dateStr;
                }
                calculate();
            }

            // ── D-day — 기준일(기본 오늘) ↔ 대상일 계산 + 일수(+/-) 역산 ──
            function renderDday() {
                content.innerHTML = '';
                const ONE_DAY = 24 * 60 * 60 * 1000;
                const saved = catState.dday || {};
                const wrap = document.createElement('div');
                wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:10px;width:100%;';
                content.appendChild(wrap);

                // 상단: [기준일] ↔ [대상일] + 초기화
                const dateRow = document.createElement('div');
                dateRow.style.cssText = 'display:flex;align-items:flex-end;justify-content:center;gap:6px;flex-wrap:wrap;';
                wrap.appendChild(dateRow);

                function makeDateCol(labelText, extraBtn = null) {
                    const col = document.createElement('div');
                    col.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:3px;';
                    const head = document.createElement('div');
                    head.style.cssText = 'display:flex;align-items:center;gap:4px;font-size:10.5px;color:var(--ws-text2);';
                    const lbl = document.createElement('span');
                    lbl.textContent = labelText;
                    head.appendChild(lbl);
                    if (extraBtn) head.appendChild(extraBtn);
                    const inp = dateInputBox();
                    col.appendChild(head);
                    col.appendChild(inp);
                    return { col, inp };
                }

                const todayBtn = document.createElement('button');
                todayBtn.type = 'button';
                todayBtn.className = 'ws-btn';
                todayBtn.textContent = '오늘';
                todayBtn.title = '기준일을 오늘로 맞추기';
                todayBtn.style.cssText = 'padding:1px 5px;font-size:9.5px;line-height:1.2;border-radius:4px;';

                const { col: baseCol, inp: baseInput } = makeDateCol('기준일', todayBtn);
                const arrow = arrowSpan();
                arrow.style.marginBottom = '5px';
                const { col: targetCol, inp: targetInput } = makeDateCol('대상일');

                const clearBtn = clearButton();
                clearBtn.style.cssText += 'height:28px;padding:0 9px;box-sizing:border-box;';

                dateRow.appendChild(baseCol);
                dateRow.appendChild(arrow);
                dateRow.appendChild(targetCol);
                dateRow.appendChild(clearBtn);

                // 중단: 기준일 대비 일수 입력 (+100, -50 등)
                const offsetRow = document.createElement('div');
                offsetRow.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;';
                wrap.appendChild(offsetRow);

                const offsetInput = document.createElement('input');
                offsetInput.type = 'text';
                offsetInput.autocomplete = 'off'; offsetInput.autocorrect = 'off'; offsetInput.autocapitalize = 'off'; offsetInput.spellcheck = false;
                offsetInput.style.cssText = 'width:76px;height:26px;line-height:26px;box-sizing:border-box;padding:0 6px;font-size:12.5px;border:1px solid var(--ws-border) !important;border-radius:6px;background:var(--ws-panel2);color:var(--ws-text);outline:none;text-align:right;';

                const unitDay = unitLabel('일');
                offsetRow.appendChild(offsetInput);
                offsetRow.appendChild(unitDay);

                // 하단: D-day 결과
                const primaryLine = document.createElement('div');
                primaryLine.style.cssText = 'font-size:16px;font-weight:700;color:var(--SmartThemeQuoteColor, currentColor);min-height:24px;margin-top:2px;';
                wrap.appendChild(primaryLine);

                let lastSide = saved.lastSide || 'dates';
                baseInput.value = saved.baseStr || todayIsoString();
                targetInput.value = saved.targetStr || '';
                offsetInput.value = saved.offsetStr || '';

                function syncTodayBtn() {
                    const isToday = baseInput.value === todayIsoString();
                    todayBtn.style.opacity = isToday ? '0.45' : '1';
                }
                function persist() {
                    catState.dday = {
                        baseStr: baseInput.value,
                        targetStr: targetInput.value,
                        offsetStr: offsetInput.value,
                        lastSide,
                    };
                }
                function setHint(text) {
                    primaryLine.textContent = text;
                    primaryLine.style.fontSize = '12px';
                    primaryLine.style.fontWeight = 'normal';
                    primaryLine.style.opacity = '0.6';
                }
                function renderResult(diffDays) {
                    primaryLine.style.fontSize = '16px';
                    primaryLine.style.fontWeight = '700';
                    primaryLine.style.opacity = '1';
                    primaryLine.textContent = diffDays === 0
                        ? 'D-Day'
                        : (diffDays > 0 ? `D-${diffDays}` : `D+${Math.abs(diffDays)}`);
                }

                function calcFromDates() {
                    syncTodayBtn();
                    const base = parseIsoDate(baseInput.value);
                    const target = parseIsoDate(targetInput.value);
                    if (!targetInput.value || !base) {
                        offsetInput.value = '';
                        setHint('날짜나 일수를 입력하세요');
                        persist();
                        return;
                    }
                    if (!target) {
                        setHint('올바른 날짜를 입력하세요');
                        persist();
                        return;
                    }
                    const diffDays = Math.round(
                        (Date.UTC(target.y, target.m - 1, target.d) - Date.UTC(base.y, base.m - 1, base.d)) / ONE_DAY
                    );
                    offsetInput.value = String(diffDays);
                    renderResult(diffDays);
                    persist();
                }

                function calcFromOffset() {
                    syncTodayBtn();
                    const raw = offsetInput.value.trim();
                    if (!raw) {
                        targetInput.value = '';
                        setHint('날짜나 일수를 입력하세요');
                        persist();
                        return;
                    }
                    if (raw === '-' || raw === '+') {
                        persist();
                        return;
                    }
                    if (!/^[+-]?\d+$/.test(raw)) {
                        setHint('정수 일수를 입력하세요');
                        persist();
                        return;
                    }
                    const base = parseIsoDate(baseInput.value);
                    if (!base) {
                        targetInput.value = '';
                        setHint('기준일을 먼저 선택하세요');
                        persist();
                        return;
                    }
                    const offset = parseInt(raw, 10);
                    const targetDt = new Date(Date.UTC(base.y, base.m - 1, base.d + offset));
                    const ty = targetDt.getUTCFullYear();
                    const tm = targetDt.getUTCMonth() + 1;
                    const td = targetDt.getUTCDate();
                    if (ty < 1 || ty > 9999) {
                        targetInput.value = '';
                        setHint('표시 가능한 날짜 범위를 벗어났습니다');
                        persist();
                        return;
                    }
                    targetInput.value = formatIsoDate(ty, tm, td);
                    renderResult(offset);
                    persist();
                }

                targetInput.addEventListener('input', () => { lastSide = 'dates'; calcFromDates(); });
                targetInput.addEventListener('change', () => { lastSide = 'dates'; calcFromDates(); });
                baseInput.addEventListener('input', () => { lastSide === 'offset' ? calcFromOffset() : calcFromDates(); });
                baseInput.addEventListener('change', () => { lastSide === 'offset' ? calcFromOffset() : calcFromDates(); });
                offsetInput.addEventListener('input', () => { lastSide = 'offset'; calcFromOffset(); });
                todayBtn.addEventListener('click', () => {
                    baseInput.value = todayIsoString();
                    lastSide === 'offset' ? calcFromOffset() : calcFromDates();
                });
                clearBtn.addEventListener('click', () => {
                    baseInput.value = todayIsoString();
                    targetInput.value = '';
                    offsetInput.value = '';
                    lastSide = 'dates';
                    calcFromDates();
                });

                if (lastSide === 'offset' && offsetInput.value.trim()) calcFromOffset();
                else calcFromDates();
            }

            function renderCategory(catKey) {
                Array.from(tabRow.children).forEach(b => b.classList.toggle('ws-btn-accent', b.dataset.cat === catKey));
                if (catKey === 'height') renderHeight();
                else if (catKey === 'volume') renderStandard(catKey);
                else if (catKey === 'age') renderAge();
                else if (catKey === 'dday') renderDday();
                else if (catKey === 'usd' || catKey === 'gbp') renderCurrency(catKey);
                else renderFixedPair(catKey);
            }

            CATS.forEach(({ key, label }) => {
                const b = document.createElement('button'); b.className = 'ws-btn'; b.textContent = label; b.dataset.cat = key;
                b.style.cssText = 'padding:3px 5px;font-size:11px;';
                b.addEventListener('click', () => renderCategory(key));
                tabRow.appendChild(b);
            });
            renderCategory('height');
            return '';
        },
    }));
}

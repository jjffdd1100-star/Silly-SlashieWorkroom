// ─── naming.js ───────────────────────────────────────────────────────────────
// /naming
// AI 호출 없이 내장 데이터베이스로 즉시 동작하는 오프라인 이름 생성기·한글 성씨 추천기·영어 애칭 사전.
// - 한국어 이름: 요즘(성+이름) / 옛날(성+이름) / 시대물(이름만) / 성 추천(이름 음운 분석 맞춤 성씨)
// - 영어 이름: 여자 / 남자 / Family Name / 애칭 (본명 ↔ 애칭 양방향 검색)

import { SlashCommandParser } from '/scripts/slash-commands/SlashCommandParser.js';
import { SlashCommand } from '/scripts/slash-commands/SlashCommand.js';
import { ARGUMENT_TYPE, SlashCommandArgument } from '/scripts/slash-commands/SlashCommandArgument.js';
import { createPanel, getPanelBody, closePanel } from './panel-ui.js';
import { copyText } from './state.js';
import { makeEnumVal } from './slash-autocomplete.js';
import { KR_SURNAME_RECOMMEND_SAMPLES } from './naming-data.js';
import {
    generateNameResult,
    recommendKoreanSurnames,
    lookupEnglishNicknames,
} from './naming-engine.js';

const PANEL_ID = 'ws-naming-panel';
const MAX_NAMING_HISTORY = 40;
const MAX_NAMING_HISTORY_LINES = 4;

const NAMING_MODES = {
    kr: [
        { key: 'modern_f', short: '요즘', sex: 'f', title: '요즘 여자 이름 (성+이름)', view: 'generator' },
        { key: 'modern_m', short: '요즘', sex: 'm', title: '요즘 남자 이름 (성+이름)', view: 'generator' },
        { key: 'retro_f', short: '옛날', sex: 'f', title: '옛날 여자 이름 (성+이름)', view: 'generator' },
        { key: 'retro_m', short: '옛날', sex: 'm', title: '옛날 남자 이름 (성+이름)', view: 'generator' },
        { key: 'period_f', short: '시대물', sex: 'f', title: '시대물 여자 이름 (이름만)', view: 'generator' },
        { key: 'period_m', short: '시대물', sex: 'm', title: '시대물 남자 이름 (이름만)', view: 'generator' },
        { key: 'surname_match', label: '성 추천', title: '한글 이름에 어울리는 성씨 추천', view: 'kr_surname' },
    ],
    en: [
        { key: 'female', short: '여자', sex: 'f', title: '여자 이름', view: 'generator' },
        { key: 'male', short: '남자', sex: 'm', title: '남자 이름', view: 'generator' },
        { key: 'surname', label: 'Family Name', title: '성 (Family Name)', view: 'generator' },
        { key: 'nickname', label: '애칭', title: '영어 이름 ↔ 애칭 양방향 검색', view: 'en_nickname' },
    ],
};

const SURNAME_SCOPES = [
    { key: 'balanced', label: '밸런스', title: '주요·일반·개성 성씨 균형 추천' },
    { key: 'common', label: '대중', title: '익숙한 주요·일반 성씨 위주 추천' },
    { key: 'distinct', label: '개성·복성', title: '개성·희귀·복성 위주 추천' },
];

const _namingState = {
    lang: 'kr',
    subMode: 'modern_f',
    lastSubMode: { kr: 'modern_f', en: 'female' },
    currentName: { kr: '', en: '' },
    history: { kr: [], en: [] },
    lastKrGiven: '',
    krGivenDirtyForMatch: false,
    surnameQuery: '',
    surnameScope: 'balanced',
    surnameShown: [],
    nicknameQuery: '',
};

// 한국어 생성 이름 → 이름(given) 매핑 (히스토리 칩 재선택 시 정확한 이름부 전달용)
const _krGivenByFullName = new Map();

function normalizeSubMode(lang, subMode) {
    if (lang === 'kr') {
        if (subMode === 'female') return 'modern_f';
        if (subMode === 'male') return 'modern_m';
    } else if (lang === 'en') {
        if (typeof subMode === 'string' && subMode.endsWith('_f')) return 'female';
        if (typeof subMode === 'string' && subMode.endsWith('_m')) return 'male';
    }
    const valid = NAMING_MODES[lang]?.some(m => m.key === subMode);
    return valid ? subMode : NAMING_MODES[lang][0].key;
}

function getModeConfig(lang = _namingState.lang, subMode = _namingState.subMode) {
    const list = NAMING_MODES[lang] || NAMING_MODES.kr;
    return list.find(m => m.key === subMode) || list[0];
}

function getActiveView() {
    return getModeConfig().view;
}

function appendSexIcon(parent, sex) {
    if (sex !== 'f' && sex !== 'm') return;
    const icon = document.createElement('i');
    icon.className = sex === 'f' ? 'fa-solid fa-venus ws-naming-sex-f' : 'fa-solid fa-mars ws-naming-sex-m';
    icon.setAttribute('aria-hidden', 'true');
    parent.appendChild(icon);
}

function createEmptyBox(lines) {
    const empty = document.createElement('div');
    empty.className = 'ws-naming-nick-empty';
    lines.forEach((line, idx) => {
        if (idx > 0) empty.appendChild(document.createElement('br'));
        empty.appendChild(document.createTextNode(line));
    });
    return empty;
}

function createSearchInputRow(placeholder) {
    const row = document.createElement('div');
    row.className = 'ws-naming-nick-search';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ws-input ws-naming-nick-input';
    input.placeholder = placeholder;
    input.autocomplete = 'off';
    input.spellcheck = false;

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ws-btn ws-naming-nick-clear';
    clearBtn.title = '검색어 지우기';
    clearBtn.setAttribute('aria-label', '검색어 지우기');
    clearBtn.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';

    row.appendChild(input);
    row.appendChild(clearBtn);
    return { row, input, clearBtn };
}

function pushHistory(lang, name) {
    if (!name) return;
    const filtered = _namingState.history[lang].filter(n => n !== name);
    filtered.unshift(name);
    _namingState.history[lang] = filtered.slice(0, MAX_NAMING_HISTORY);
}

// ── 뷰 1: 랜덤 이름 생성기 (한국어 요즘/옛날/시대물 & 영어 여자/남자/Family Name) ──────
function createGeneratorView() {
    const wrap = document.createElement('div');

    const resultCard = document.createElement('div');
    resultCard.className = 'ws-naming-card';
    resultCard.title = '클릭하면 클립보드에 복사됩니다';

    const nameEl = document.createElement('div');
    nameEl.className = 'ws-naming-result';

    const hintEl = document.createElement('div');
    hintEl.className = 'ws-naming-hint';
    hintEl.textContent = '탭하여 복사';

    resultCard.appendChild(nameEl);
    resultCard.appendChild(hintEl);
    wrap.appendChild(resultCard);

    const actionRow = document.createElement('div');
    actionRow.style.cssText = 'display:flex;margin-top:10px;';

    const genBtn = document.createElement('button');
    genBtn.type = 'button';
    genBtn.className = 'ws-btn ws-btn-accent ws-naming-gen-btn';
    genBtn.innerHTML = '<i class="fa-solid fa-feather-pointed" style="margin-right:6px;"></i>생성';

    actionRow.appendChild(genBtn);
    wrap.appendChild(actionRow);

    const histSection = document.createElement('div');
    histSection.className = 'ws-naming-history';
    wrap.appendChild(histSection);

    let copyFeedbackTimer = null;
    function showCopiedFeedback() {
        if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
        hintEl.textContent = '복사됨 ✓';
        hintEl.classList.add('is-copied');
        copyFeedbackTimer = setTimeout(() => {
            hintEl.textContent = '탭하여 복사';
            hintEl.classList.remove('is-copied');
        }, 900);
    }

    function flashNamePop() {
        nameEl.classList.remove('is-popping');
        void nameEl.offsetWidth;
        nameEl.classList.add('is-popping');
    }

    function renderHistory() {
        histSection.innerHTML = '';
        const lang = _namingState.lang;
        const past = _namingState.history[lang];
        if (!past.length) return;

        const label = document.createElement('div');
        label.className = 'ws-naming-hist-label';

        const labelText = document.createElement('span');
        labelText.textContent = '방금 나온 이름';

        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'ws-naming-hist-clear';
        clearBtn.title = '방금 나온 이름 캐시 비우기';
        clearBtn.setAttribute('aria-label', '방금 나온 이름 캐시 비우기');
        clearBtn.innerHTML = '<i class="fa-solid fa-trash-can" aria-hidden="true"></i><span>비우기</span>';
        clearBtn.addEventListener('click', () => {
            _namingState.history[lang] = [];
            renderHistory();
        });

        label.appendChild(labelText);
        label.appendChild(clearBtn);
        histSection.appendChild(label);

        const chips = document.createElement('div');
        chips.className = 'ws-naming-chips';
        histSection.appendChild(chips);

        const canMeasure = chips.offsetWidth > 0;
        const itemsToRender = canMeasure ? past : past.slice(0, 20);
        const frag = document.createDocumentFragment();
        const appended = [];

        for (const item of itemsToRender) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'ws-btn ws-naming-chip';
            chip.textContent = item;
            chip.title = '클릭해 선택 및 복사';
            chip.addEventListener('click', async () => {
                const prev = _namingState.currentName[lang];
                if (prev && prev !== item) {
                    pushHistory(lang, prev);
                }
                _namingState.history[lang] = _namingState.history[lang].filter(n => n !== item);
                _namingState.currentName[lang] = item;
                if (lang === 'kr') {
                    const cachedGiven = _krGivenByFullName.get(item);
                    if (cachedGiven) {
                        _namingState.lastKrGiven = cachedGiven;
                        _namingState.krGivenDirtyForMatch = true;
                    }
                }
                render(true);
                const ok = await copyText(item, false);
                if (ok) showCopiedFeedback();
            });
            frag.appendChild(chip);
            appended.push(chip);
        }
        chips.appendChild(frag);

        if (canMeasure) {
            const rowTops = [];
            let cutIndex = -1;
            for (let i = 0; i < appended.length; i++) {
                const top = appended[i].offsetTop;
                const lastTop = rowTops[rowTops.length - 1];
                if (rowTops.length === 0 || Math.abs(top - lastTop) > 4) {
                    rowTops.push(top);
                }
                if (rowTops.length > MAX_NAMING_HISTORY_LINES) {
                    cutIndex = i;
                    break;
                }
            }
            if (cutIndex >= 0) {
                for (let i = cutIndex; i < appended.length; i++) appended[i].remove();
            }
        }
    }

    function render(animate = false) {
        const lang = _namingState.lang;
        nameEl.textContent = _namingState.currentName[lang] || '—';
        if (animate) flashNamePop();
        renderHistory();
    }

    function roll() {
        const lang = _namingState.lang;
        _namingState.subMode = normalizeSubMode(lang, _namingState.subMode);
        const prev = _namingState.currentName[lang];
        const recent = [prev, ..._namingState.history[lang]].filter(Boolean);
        const res = generateNameResult(lang, _namingState.subMode, recent);

        if (prev && prev !== res.name) {
            pushHistory(lang, prev);
        }
        _namingState.history[lang] = _namingState.history[lang].filter(n => n !== res.name);
        _namingState.currentName[lang] = res.name;

        if (lang === 'kr' && res.given) {
            _krGivenByFullName.set(res.name, res.given);
            _namingState.lastKrGiven = res.given;
            _namingState.krGivenDirtyForMatch = true;
        }
        render(true);
    }

    resultCard.addEventListener('click', async () => {
        const cur = _namingState.currentName[_namingState.lang];
        if (!cur) return;
        const ok = await copyText(cur, false);
        if (ok) showCopiedFeedback();
    });
    genBtn.addEventListener('click', roll);

    return {
        el: wrap,
        render,
        roll,
        focus: () => { try { genBtn.focus(); } catch { } },
    };
}

// ── 뷰 2: 한글 이름 맞춤 성씨 추천기 ─────────────────────────────────────────────
function createKrSurnameView() {
    const wrap = document.createElement('div');
    wrap.className = 'ws-naming-match-wrap';
    wrap.style.display = 'none';

    const { row: searchRow, input, clearBtn } = createSearchInputRow('성씨를 붙일 한글 이름 (예: 성준, 서연, 솔)');
    wrap.appendChild(searchRow);

    const toolbar = document.createElement('div');
    toolbar.className = 'ws-naming-match-toolbar';

    const scopesWrap = document.createElement('div');
    scopesWrap.className = 'ws-naming-match-scopes';

    const scopeBtns = new Map();
    SURNAME_SCOPES.forEach(scope => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ws-btn';
        b.textContent = scope.label;
        b.title = scope.title;
        b.addEventListener('click', () => {
            if (_namingState.surnameScope === scope.key) return;
            _namingState.surnameScope = scope.key;
            _namingState.surnameShown = [];
            render({ reroll: false });
        });
        scopesWrap.appendChild(b);
        scopeBtns.set(scope.key, b);
    });

    const rerollBtn = document.createElement('button');
    rerollBtn.type = 'button';
    rerollBtn.className = 'ws-btn ws-naming-match-reroll';
    rerollBtn.title = '같은 이름에 어울리는 다른 성씨 조합 보기';
    rerollBtn.innerHTML = '<i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i><span>다른 조합</span>';

    toolbar.appendChild(scopesWrap);
    toolbar.appendChild(rerollBtn);
    wrap.appendChild(toolbar);

    const bodyEl = document.createElement('div');
    bodyEl.className = 'ws-naming-match-body';
    wrap.appendChild(bodyEl);

    const cardTimers = new WeakMap();

    function syncScopeButtons() {
        scopeBtns.forEach((btn, key) => {
            btn.className = 'ws-btn' + (_namingState.surnameScope === key ? ' ws-btn-accent' : '');
        });
    }

    function render({ reroll = false } = {}) {
        if (input.value !== _namingState.surnameQuery) {
            input.value = _namingState.surnameQuery;
        }
        clearBtn.style.display = _namingState.surnameQuery.trim() ? '' : 'none';
        syncScopeButtons();

        const res = recommendKoreanSurnames(_namingState.surnameQuery, {
            scope: _namingState.surnameScope,
            excludeSurnames: reroll ? _namingState.surnameShown : [],
            reroll,
        });
        rerollBtn.disabled = !(res.status === 'ok' && res.canReroll);
        bodyEl.innerHTML = '';

        if (res.status === 'empty') {
            bodyEl.appendChild(createEmptyBox([
                '한글 이름을 입력하면 발음·받침·초성 균형이 맞는 성씨를 추천합니다.',
                '한국어 생성 탭에서 바로 넘어오면 방금 나온 이름이 자동 입력됩니다.',
            ]));

            const samplesWrap = document.createElement('div');
            samplesWrap.className = 'ws-naming-match-samples';

            const sampleTitle = document.createElement('div');
            sampleTitle.className = 'ws-naming-nick-group-title';
            sampleTitle.textContent = '예시 이름으로 바로 보기';
            samplesWrap.appendChild(sampleTitle);

            const chips = document.createElement('div');
            chips.className = 'ws-naming-chips';
            KR_SURNAME_RECOMMEND_SAMPLES.forEach(sample => {
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'ws-btn ws-naming-chip';
                chip.textContent = sample;
                chip.title = `'${sample}'에 어울리는 성씨 추천`;
                chip.addEventListener('click', () => {
                    _namingState.surnameQuery = sample;
                    _namingState.surnameShown = [];
                    _namingState.krGivenDirtyForMatch = false;
                    render({ reroll: false });
                    input.focus();
                });
                chips.appendChild(chip);
            });
            samplesWrap.appendChild(chips);
            bodyEl.appendChild(samplesWrap);
            return;
        }

        if (res.status === 'incomplete' || res.status === 'invalid') {
            bodyEl.appendChild(createEmptyBox([res.message]));
            return;
        }

        _namingState.surnameShown = res.items.map(item => item.surname);

        if (!res.items.length) {
            bodyEl.appendChild(createEmptyBox([
                '조건에 맞는 성씨 추천 결과가 없습니다.',
                '다른 범위(밸런스/대중/개성·복성)를 선택해 보세요.',
            ]));
            return;
        }

        const summaryEl = document.createElement('div');
        summaryEl.className = 'ws-naming-match-summary';
        summaryEl.textContent = res.summary;
        bodyEl.appendChild(summaryEl);

        const grid = document.createElement('div');
        grid.className = 'ws-naming-match-grid';
        const frag = document.createDocumentFragment();

        res.items.forEach(item => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'ws-naming-match-card';
            card.title = `${item.fullName} (${item.tagText}) — 클릭해 복사`;

            const nameSpan = document.createElement('div');
            nameSpan.className = 'ws-naming-match-name';
            nameSpan.textContent = item.fullName;

            const tagSpan = document.createElement('div');
            tagSpan.className = 'ws-naming-match-tag';
            tagSpan.textContent = item.tagText;

            card.appendChild(nameSpan);
            card.appendChild(tagSpan);

            card.addEventListener('click', async () => {
                const ok = await copyText(item.fullName, false);
                if (!ok) return;
                const prevTimer = cardTimers.get(card);
                if (prevTimer) clearTimeout(prevTimer);
                tagSpan.textContent = '복사됨 ✓';
                tagSpan.classList.add('is-copied');
                cardTimers.set(card, setTimeout(() => {
                    tagSpan.textContent = item.tagText;
                    tagSpan.classList.remove('is-copied');
                }, 900));
            });

            frag.appendChild(card);
        });

        grid.appendChild(frag);
        bodyEl.appendChild(grid);
    }

    input.addEventListener('input', () => {
        _namingState.surnameQuery = input.value;
        _namingState.surnameShown = [];
        _namingState.krGivenDirtyForMatch = false;
        render({ reroll: false });
    });
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault();
            if (!rerollBtn.disabled) render({ reroll: true });
        }
    });
    clearBtn.addEventListener('click', () => {
        _namingState.surnameQuery = '';
        _namingState.surnameShown = [];
        _namingState.krGivenDirtyForMatch = false;
        input.value = '';
        render({ reroll: false });
        input.focus();
    });
    rerollBtn.addEventListener('click', () => {
        if (!rerollBtn.disabled) render({ reroll: true });
    });

    return {
        el: wrap,
        render,
        focus: () => { try { input.focus(); } catch { } },
    };
}

// ── 뷰 3: 영어 본명 ↔ 애칭 양방향 검색 ─────────────────────────────────────────
function createEnNicknameView() {
    const wrap = document.createElement('div');
    wrap.className = 'ws-naming-nick-wrap';
    wrap.style.display = 'none';

    const { row: searchRow, input, clearBtn } = createSearchInputRow('영문 이름 또는 애칭 양방향 검색');
    wrap.appendChild(searchRow);

    const resultsEl = document.createElement('div');
    resultsEl.className = 'ws-naming-nick-results ws-thin-scroll';
    wrap.appendChild(resultsEl);

    function appendChipGroup(titleText, items, headerSex = '') {
        if (!items.length) return;
        const group = document.createElement('div');

        const header = document.createElement('div');
        header.className = 'ws-naming-nick-group-title';
        const headerText = document.createElement('span');
        headerText.textContent = titleText;
        header.appendChild(headerText);
        if (headerSex) {
            header.appendChild(document.createTextNode(' '));
            appendSexIcon(header, headerSex);
        }
        group.appendChild(header);

        const chips = document.createElement('div');
        chips.className = 'ws-naming-chips';
        const frag = document.createDocumentFragment();

        for (const item of items) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'ws-btn ws-naming-chip ws-naming-nick-chip';
            const label = document.createElement('span');
            label.textContent = item.name;
            chip.appendChild(label);
            if (item.sex) appendSexIcon(chip, item.sex);

            chip.title = `'${item.name}' 검색`;
            chip.addEventListener('click', () => {
                _namingState.nicknameQuery = item.name;
                render();
                input.focus();
            });
            frag.appendChild(chip);
        }

        chips.appendChild(frag);
        group.appendChild(chips);
        resultsEl.appendChild(group);
    }

    function render() {
        if (input.value !== _namingState.nicknameQuery) {
            input.value = _namingState.nicknameQuery;
        }
        const res = lookupEnglishNicknames(_namingState.nicknameQuery);
        clearBtn.style.display = res.isEmpty ? 'none' : '';
        resultsEl.innerHTML = '';

        if (res.isEmpty) {
            resultsEl.appendChild(createEmptyBox([
                '본명을 넣으면 애칭이, 애칭을 넣으면 본명이 나옵니다.',
                '영어 여자·남자 탭에서 바로 넘어오면 이름이 자동 입력됩니다.',
            ]));
            return;
        }

        if (res.asFull || res.asNick.length) {
            if (res.asFull) {
                appendChipGroup(
                    `${res.asFull.name}의 애칭 (본명 → 애칭)`,
                    res.asFull.items.map(name => ({ name, sex: '' })),
                    res.asFull.sex
                );
            }
            if (res.asNick.length) {
                appendChipGroup(
                    `${res.query}을(를) 애칭으로 쓰는 본명 (애칭 → 본명)`,
                    res.asNick
                );
            }
            return;
        }

        if (res.suggestions.length) {
            appendChipGroup('비슷한 이름 (클릭해 검색)', res.suggestions);
            return;
        }

        resultsEl.appendChild(createEmptyBox([
            `'${res.query}'에 등록된 영어 애칭 데이터가 없습니다.`,
            '다른 철자나 이름을 입력해 보세요.',
        ]));
    }

    input.addEventListener('input', () => {
        _namingState.nicknameQuery = input.value;
        render();
    });
    clearBtn.addEventListener('click', () => {
        _namingState.nicknameQuery = '';
        input.value = '';
        render();
        input.focus();
    });

    return {
        el: wrap,
        render,
        focus: () => { try { input.focus(); } catch { } },
    };
}

// ── 패널 조립 및 탭 전환 ────────────────────────────────────────────────────────
function openNamingPanel(forceOpen = false) {
    if (document.getElementById(PANEL_ID)) {
        closePanel(PANEL_ID);
        if (!forceOpen) return;
    }

    const panel = createPanel(PANEL_ID);
    const body = getPanelBody(panel);
    body.style.textAlign = 'center';

    const title = document.createElement('div');
    title.style.cssText = 'font-weight:600;margin-bottom:10px;display:flex;align-items:center;justify-content:center;font-size:13px;letter-spacing:-0.2px;';
    title.innerHTML = '<span><i class="fa-solid fa-signature" style="margin-right:6px;color:var(--SmartThemeQuoteColor, var(--ws-text2));"></i>랜덤 이름 생성기</span>';
    body.appendChild(title);

    const langTabs = document.createElement('div');
    langTabs.className = 'ws-naming-tabs';
    body.appendChild(langTabs);

    const subTabs = document.createElement('div');
    subTabs.className = 'ws-naming-subtabs';
    body.appendChild(subTabs);

    const views = {
        generator: createGeneratorView(),
        kr_surname: createKrSurnameView(),
        en_nickname: createEnNicknameView(),
    };
    body.appendChild(views.generator.el);
    body.appendChild(views.kr_surname.el);
    body.appendChild(views.en_nickname.el);

    function syncViewMode() {
        const active = getActiveView();
        Object.entries(views).forEach(([key, view]) => {
            view.el.style.display = key === active ? '' : 'none';
        });
        if (active === 'kr_surname') views.kr_surname.render({ reroll: false });
        else if (active === 'en_nickname') views.en_nickname.render();
    }

    function focusActiveView() {
        const view = views[getActiveView()];
        if (view) requestAnimationFrame(() => view.focus());
    }

    function handleSubModeClick(mode) {
        const prevMode = _namingState.subMode;
        const alreadySame = prevMode === mode.key;

        // 영어 여자·남자 탭 → 애칭 탭 자동 전달
        if (
            mode.key === 'nickname'
            && !alreadySame
            && (prevMode === 'female' || prevMode === 'male')
            && /^[a-zA-Z\s'-]+$/.test(_namingState.currentName.en)
        ) {
            _namingState.nicknameQuery = _namingState.currentName.en;
        }

        // 한국어 생성 탭 → 성 추천 탭 자동 전달
        if (
            mode.key === 'surname_match'
            && !alreadySame
            && (_namingState.krGivenDirtyForMatch || (!_namingState.surnameQuery && _namingState.lastKrGiven))
        ) {
            _namingState.surnameQuery = _namingState.lastKrGiven;
            _namingState.surnameShown = [];
            _namingState.krGivenDirtyForMatch = false;
        }

        _namingState.subMode = mode.key;
        _namingState.lastSubMode[_namingState.lang] = mode.key;
        renderTabs();
        syncViewMode();

        if (mode.view === 'generator') {
            views.generator.roll();
        } else if (!alreadySame) {
            focusActiveView();
        }
    }

    function renderTabs() {
        _namingState.subMode = normalizeSubMode(_namingState.lang, _namingState.subMode);
        _namingState.lastSubMode[_namingState.lang] = _namingState.subMode;

        langTabs.innerHTML = '';
        [
            { key: 'kr', label: '한국어 이름' },
            { key: 'en', label: '영어 이름' },
        ].forEach(({ key, label }) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ws-btn' + (_namingState.lang === key ? ' ws-btn-accent' : '');
            b.textContent = label;
            b.addEventListener('click', () => {
                if (_namingState.lang === key) return;
                _namingState.lang = key;
                _namingState.subMode = normalizeSubMode(key, _namingState.lastSubMode[key]);
                renderTabs();
                syncViewMode();
                if (getActiveView() === 'generator') {
                    views.generator.roll();
                } else {
                    focusActiveView();
                }
            });
            langTabs.appendChild(b);
        });

        subTabs.innerHTML = '';
        subTabs.classList.toggle('is-kr', _namingState.lang === 'kr');
        NAMING_MODES[_namingState.lang].forEach(mode => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ws-btn' + (_namingState.subMode === mode.key ? ' ws-btn-accent' : '');
            if (mode.sex) {
                const sp = document.createElement('span');
                sp.textContent = mode.short;
                b.appendChild(sp);
                appendSexIcon(b, mode.sex);
                b.title = mode.title;
                b.setAttribute('aria-label', mode.title);
            } else {
                b.textContent = mode.label;
                if (mode.title) b.title = mode.title;
            }
            b.addEventListener('click', () => handleSubModeClick(mode));
            subTabs.appendChild(b);
        });
    }

    renderTabs();
    syncViewMode();
    if (getActiveView() === 'generator') {
        if (!_namingState.currentName[_namingState.lang]) {
            views.generator.roll();
        } else {
            views.generator.render(false);
        }
    }
    focusActiveView();
}

export function registerNamingCommands() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'naming',
        helpString: 'Open offline name generator, Korean surname matcher, & English nickname lookup. Usage: /naming [kr|en|성 추천|한글이름]',
        unnamedArgumentList: [SlashCommandArgument.fromProps({
            description: 'Language (kr, en), 성 추천, or Korean given name (optional)',
            typeList: [ARGUMENT_TYPE.STRING],
            isRequired: false,
            enumList: [
                makeEnumVal('kr', '한국어 이름 랜덤 생성'),
                makeEnumVal('en', '영어 이름 · 애칭 생성/검색'),
                makeEnumVal('성 추천', '한글 이름에 어울리는 성씨 추천'),
            ],
        })],
        callback: (_a, value) => {
            const raw = String(value ?? '').trim();
            const arg = raw.toLowerCase();
            const compact = raw.replace(/\s+/g, '');
            let forceOpen = false;

            if (arg === 'en' || arg === 'eng' || arg === 'english' || arg === '영어') {
                _namingState.lang = 'en';
                _namingState.subMode = normalizeSubMode('en', _namingState.lastSubMode.en || _namingState.subMode);
                _namingState.currentName.en = '';
                forceOpen = true;
            } else if (arg === 'kr' || arg === 'ko' || arg === 'kor' || arg === 'korean' || arg === '한국어') {
                _namingState.lang = 'kr';
                _namingState.subMode = normalizeSubMode('kr', _namingState.lastSubMode.kr || _namingState.subMode);
                _namingState.currentName.kr = '';
                forceOpen = true;
            } else if (arg === '성 추천' || compact === '성추천' || arg === 'kr-surname' || arg === 'surname-match') {
                _namingState.lang = 'kr';
                _namingState.subMode = 'surname_match';
                _namingState.lastSubMode.kr = 'surname_match';
                forceOpen = true;
            } else if (/^[가-힣]{1,3}$/.test(compact)) {
                _namingState.lang = 'kr';
                _namingState.subMode = 'surname_match';
                _namingState.lastSubMode.kr = 'surname_match';
                _namingState.surnameQuery = compact;
                _namingState.surnameShown = [];
                _namingState.krGivenDirtyForMatch = false;
                forceOpen = true;
            }

            openNamingPanel(forceOpen);
            return '';
        },
    }));
}

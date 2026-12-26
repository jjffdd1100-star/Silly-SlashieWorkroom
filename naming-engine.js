// ─── naming-engine.js ────────────────────────────────────────────────────────
// /naming 오프라인 음운 분석, 한국어·영어 랜덤 이름 생성, 맞춤 성씨 추천 및 영어 애칭 검색 엔진.

import {
    KR_SURNAME_TIERS,
    KR_SURNAME_WEIGHTS,
    KR_DOUBLE_SURNAMES,
    KR_DOUBLE_SURNAME_WEIGHTS,
    KR_NOUN_PRONE_SURNAMES,
    KR_AWKWARD_PREFIX_WORDS,
    KR_STANDALONE_GIVEN_WORDS,
    KR_POOLS,
    EN_POOLS,
    EN_SURNAME_ROOTS,
    EN_SURNAME_SUFFIXES,
    EN_NICKNAME_ENTRIES,
} from './naming-data.js';

const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const JUNG = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'];
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

const SYLLABLE_CACHE = new Map();

/**
 * 완성형 한글 1음절을 초·중·종성 및 조음/음운 자질로 분해한다.
 * @param {string} ch
 */
export function analyzeHangulSyllable(ch) {
    if (typeof ch !== 'string' || !ch) return null;
    const key = ch[0];
    if (SYLLABLE_CACHE.has(key)) return SYLLABLE_CACHE.get(key);

    const code = key.charCodeAt(0) - 0xAC00;
    if (code < 0 || code > 11171) return null;

    const cho = CHO[Math.floor(code / 588)];
    const jung = JUNG[Math.floor((code % 588) / 28)];
    const jong = JONG[code % 28];

    let choPlace = 'alveolar';
    if (cho === 'ㅇ') choPlace = 'null';
    else if (cho === 'ㅎ') choPlace = 'glottal';
    else if ('ㅂㅃㅍㅁ'.includes(cho)) choPlace = 'labial';
    else if ('ㅅㅆ'.includes(cho)) choPlace = 'sibilant_alv';
    else if ('ㅈㅉㅊ'.includes(cho)) choPlace = 'palatal';
    else if ('ㄱㄲㅋ'.includes(cho)) choPlace = 'velar';

    const isSibilant = 'ㅅㅆㅈㅉㅊ'.includes(cho);

    let vowelBase = jung;
    if ('ㅏㅑㅘ'.includes(jung)) vowelBase = 'ㅏ';
    else if ('ㅐㅒㅙㅔㅖㅞㅚ'.includes(jung)) vowelBase = 'ㅐ';
    else if ('ㅓㅕㅝ'.includes(jung)) vowelBase = 'ㅓ';
    else if ('ㅗㅛ'.includes(jung)) vowelBase = 'ㅗ';
    else if ('ㅜㅠ'.includes(jung)) vowelBase = 'ㅜ';
    else if ('ㅡㅢ'.includes(jung)) vowelBase = 'ㅡ';
    else if ('ㅣㅟ'.includes(jung)) vowelBase = 'ㅣ';

    const vowelTone = 'ㅏㅑㅗㅛㅘㅙㅚ'.includes(jung)
        ? 'bright'
        : ('ㅓㅕㅜㅠㅝㅞㅟㅡ'.includes(jung) ? 'dark' : 'neutral');
    const hasYGlide = 'ㅑㅒㅕㅖㅛㅠ'.includes(jung);
    const hasWGlide = 'ㅘㅙㅚㅝㅞㅟ'.includes(jung);

    let jongRep = '';
    if (jong) {
        if ('ㄱㄲㅋㄳㄺ'.includes(jong)) jongRep = 'ㄱ';
        else if ('ㄴㄵㄶ'.includes(jong)) jongRep = 'ㄴ';
        else if ('ㄷㅅㅆㅈㅊㅌㅎ'.includes(jong)) jongRep = 'ㄷ';
        else if ('ㄹㄼㄽㄾㅀ'.includes(jong)) jongRep = 'ㄹ';
        else if ('ㅁㄻ'.includes(jong)) jongRep = 'ㅁ';
        else if ('ㅂㅍㅄㄿ'.includes(jong)) jongRep = 'ㅂ';
        else if (jong === 'ㅇ') jongRep = 'ㅇ';
    }

    const hasJong = jongRep !== '';
    const isSonorantJong = !hasJong || 'ㄴㄹㅁㅇ'.includes(jongRep);
    const isObstruentJong = hasJong && !isSonorantJong;

    const info = {
        ch: key,
        cho,
        jung,
        jong,
        choPlace,
        isSibilant,
        vowelBase,
        vowelTone,
        hasYGlide,
        hasWGlide,
        jongRep,
        hasJong,
        isSonorantJong,
        isObstruentJong,
    };
    SYLLABLE_CACHE.set(key, info);
    return info;
}

/**
 * 음절 조합 이름의 음운 조화 판정 (뭉개짐·거친 받침 충돌·초성 반복 방지).
 */
export function isHarmoniousGivenPair(c1, c2) {
    if (!c1 || !c2 || c1 === c2) return false;
    const s1 = analyzeHangulSyllable(c1);
    const s2 = analyzeHangulSyllable(c2);
    if (!s1 || !s2) return false;

    if (s1.cho !== 'ㅇ' && s1.cho === s2.cho) return false;
    if (s2.cho === 'ㅇ') {
        if (s1.hasJong && s1.jongRep === s2.jongRep) return false;
        if (
            !s1.hasJong
            && (s1.jung === s2.jung || (s1.jung === 'ㅠ' && s2.jung === 'ㅜ') || (s1.jung === 'ㅛ' && s2.jung === 'ㅗ'))
        ) {
            return false;
        }
    }
    if (!s1.isSonorantJong && !s2.isSonorantJong) return false;
    if (s1.jongRep === 'ㄱ' && 'ㄱㄲㅋ'.includes(s2.cho)) return false;
    if ((s1.jongRep === 'ㄴ' && s2.cho === 'ㄹ') || (s1.jongRep === 'ㄹ' && s2.cho === 'ㄴ')) return false;
    return true;
}

/**
 * 성씨와 이름 간 발음 충돌·유음화/비음화 왜곡·어색한 단어 연상 차단.
 */
export function isHarmoniousSurnameAndGiven(surname, given) {
    if (!surname || !given) return false;
    const sChar = surname[surname.length - 1];
    const gChars = [...given];
    if (surname === given || gChars.includes(sChar)) return false;
    if (surname.length === 2 && gChars.includes(surname[0])) return false;
    if (surname.length === 1 && gChars.length >= 1 && KR_AWKWARD_PREFIX_WORDS.has(surname + gChars[0])) return false;

    const ss = analyzeHangulSyllable(sChar);
    const sg1 = analyzeHangulSyllable(gChars[0]);
    if (!ss || !sg1) return true;
    const sg2 = gChars[1] ? analyzeHangulSyllable(gChars[1]) : null;

    // 초성+핵모음 또는 초성+대표받침 겹침 방지 (예: 서성준, 송성준)
    if (ss.cho !== 'ㅇ' && ss.cho === sg1.cho && ss.vowelBase === sg1.vowelBase) return false;
    if (ss.cho !== 'ㅇ' && ss.cho === sg1.cho && ss.hasJong && ss.jongRep === sg1.jongRep) return false;
    // 외자 이름과 성씨의 운율 완전 겹침 방지
    if (!sg2 && ss.vowelBase === sg1.vowelBase && ss.hasJong && ss.jongRep === sg1.jongRep) return false;
    // 성+이름 3음절 동일 자음 초성 방지
    if (sg2 && ss.cho !== 'ㅇ' && ss.cho === sg1.cho && ss.cho === sg2.cho) return false;
    // 유음화/비음화 발음 왜곡 (신라→실라, 설나→설라, 김로아→김노아)
    if ((ss.jongRep === 'ㄴ' && sg1.cho === 'ㄹ') || (ss.jongRep === 'ㄹ' && sg1.cho === 'ㄴ')) return false;
    if ((ss.jongRep === 'ㅁ' || ss.jongRep === 'ㅇ') && sg1.cho === 'ㄹ') return false;
    // 동일 조음 위치 파열음 충돌 (박규, 석기, 엽빈 등)
    if (ss.jongRep === 'ㄱ' && 'ㄱㄲㅋ'.includes(sg1.cho)) return false;
    if (ss.jongRep === 'ㅂ' && 'ㅂㅃㅍ'.includes(sg1.cho)) return false;

    return true;
}

function randomInt(max) {
    if (max <= 1) return 0;
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        const buf = new Uint32Array(1);
        const limit = Math.floor(0x100000000 / max) * max;
        let x;
        do {
            crypto.getRandomValues(buf);
            x = buf[0];
        } while (x >= limit);
        return x % max;
    }
    return Math.floor(Math.random() * max);
}

function pickWeightedEntry(groups) {
    const total = groups.reduce((sum, g) => sum + g.weight, 0);
    let r = randomInt(total);
    for (const g of groups) {
        if (r < g.weight) return g;
        r -= g.weight;
    }
    return groups[0];
}

function pickWeightedItem(items, weightMap) {
    if (!items.length) return '';
    if (!weightMap) return items[randomInt(items.length)];
    let total = 0;
    const weights = items.map(item => {
        const w = Math.max(1, Math.round((weightMap[item] ?? 1) * 10));
        total += w;
        return w;
    });
    let r = randomInt(total);
    for (let i = 0; i < items.length; i++) {
        if (r < weights[i]) return items[i];
        r -= weights[i];
    }
    return items[0];
}

function pickKoreanSurname() {
    const tier = pickWeightedEntry(KR_SURNAME_TIERS);
    return pickWeightedItem(tier.items, KR_SURNAME_WEIGHTS);
}

function rollKoreanTwoSyllableGiven(pool) {
    // 40% 검증된 완제품 풀 + 60% 음절 조립 + 음운 필터 하이브리드
    if (!pool.syllableGroups?.length || randomInt(100) < 40) {
        return pool.given2[randomInt(pool.given2.length)];
    }
    for (let attempt = 0; attempt < 24; attempt++) {
        const g = pickWeightedEntry(pool.syllableGroups);
        const c1 = g.first[randomInt(g.first.length)];
        const c2 = g.second[randomInt(g.second.length)];
        if (isHarmoniousGivenPair(c1, c2)) return c1 + c2;
    }
    return pool.given2[randomInt(pool.given2.length)];
}

// 한국어 풀네임 길이 가중치: 3글자 95% / 2글자(외자 이름) 3% / 4글자(복성+2음절 이름) 2%
function rollKrFullNameLength() {
    const r = randomInt(100);
    if (r < 95) return 3;
    if (r < 98) return 2;
    return 4;
}

function buildKoreanCandidate(pool) {
    if (pool.givenOnly) {
        const given = (pool.given1.length && randomInt(100) < 5)
            ? pool.given1[randomInt(pool.given1.length)]
            : rollKoreanTwoSyllableGiven(pool);
        return { name: given, surname: '', given };
    }

    const targetLen = rollKrFullNameLength();
    if (targetLen === 2 && pool.given1.length) {
        for (let i = 0; i < 12; i++) {
            const surname = pickKoreanSurname();
            const given = pool.given1[randomInt(pool.given1.length)];
            if (isHarmoniousSurnameAndGiven(surname, given)) {
                return { name: surname + given, surname, given };
            }
        }
    }

    if (targetLen === 4 && pool.surnames2.length && pool.given2.length) {
        for (let i = 0; i < 12; i++) {
            const surname = pickWeightedItem(pool.surnames2, KR_DOUBLE_SURNAME_WEIGHTS);
            const given = rollKoreanTwoSyllableGiven(pool);
            if (isHarmoniousSurnameAndGiven(surname, given)) {
                return { name: surname + given, surname, given };
            }
        }
    }

    for (let i = 0; i < 16; i++) {
        const surname = pickKoreanSurname();
        const given = rollKoreanTwoSyllableGiven(pool);
        if (isHarmoniousSurnameAndGiven(surname, given)) {
            return { name: surname + given, surname, given };
        }
    }

    // 최종 폴백에서도 음운 조화 검사를 우회하지 않도록 주요/일반 성씨 순회 보장
    const fallbackPool = [...KR_SURNAME_TIERS[0].items, ...KR_SURNAME_TIERS[1].items];
    for (let i = 0; i < 6; i++) {
        const given = pool.given2[randomInt(pool.given2.length)];
        const startIdx = randomInt(fallbackPool.length);
        for (let offset = 0; offset < fallbackPool.length; offset++) {
            const surname = fallbackPool[(startIdx + offset) % fallbackPool.length];
            if (isHarmoniousSurnameAndGiven(surname, given)) {
                return { name: surname + given, surname, given };
            }
        }
    }
    const given = pool.given2[randomInt(pool.given2.length)];
    return { name: `김${given}`, surname: '김', given };
}

function pickFromPool(pool, excludeSet) {
    if (!pool.length) return '';
    for (let attempt = 0; attempt < 10; attempt++) {
        const cand = pool[randomInt(pool.length)];
        if (!excludeSet || !excludeSet.has(cand)) return cand;
    }
    return pool[randomInt(pool.length)];
}

function isNaturalEnglishCompound(root, suffix) {
    const rl = root.toLowerCase();
    if (rl === suffix || rl.includes(suffix) || suffix.includes(rl)) return false;
    if (rl[rl.length - 1] === suffix[0]) return false;
    if ((rl.endsWith('sh') || rl.endsWith('th')) && (suffix.startsWith('sh') || suffix.startsWith('th'))) return false;
    if (rl.endsWith('s') && (suffix.startsWith('sh') || suffix.startsWith('st') || suffix.startsWith('sw'))) return false;
    return true;
}

function rollEnglishSurname(excludeSet) {
    for (let attempt = 0; attempt < 12; attempt++) {
        let cand;
        if (randomInt(100) < 30) {
            for (let tries = 0; tries < 16; tries++) {
                const root = EN_SURNAME_ROOTS[randomInt(EN_SURNAME_ROOTS.length)];
                const suffix = EN_SURNAME_SUFFIXES[randomInt(EN_SURNAME_SUFFIXES.length)];
                if (isNaturalEnglishCompound(root, suffix)) {
                    cand = root + suffix;
                    break;
                }
            }
        }
        if (!cand) cand = EN_POOLS.enSurname[randomInt(EN_POOLS.enSurname.length)];
        if (!excludeSet || !excludeSet.has(cand)) return cand;
    }
    return pickFromPool(EN_POOLS.enSurname, excludeSet);
}

/**
 * 지정한 언어·카테고리로 랜덤 이름 및 분리 정보({ name, surname, given })를 생성한다.
 * @param {'kr'|'en'} lang
 * @param {string} subMode
 * @param {string[]} recentList 최근 중복 회피용 목록
 */
export function generateNameResult(lang = 'kr', subMode = 'modern_f', recentList = []) {
    const exclude = new Set(recentList);
    if (lang === 'kr') {
        const pool = KR_POOLS[subMode] || KR_POOLS.modern_f;
        for (let attempt = 0; attempt < 16; attempt++) {
            const cand = buildKoreanCandidate(pool);
            if (!exclude.has(cand.name)) return cand;
        }
        return buildKoreanCandidate(pool);
    }
    if (subMode === 'surname') {
        const name = rollEnglishSurname(exclude);
        return { name, surname: name, given: '' };
    }
    if (subMode === 'male') {
        const name = pickFromPool(EN_POOLS.enMale, exclude);
        return { name, surname: '', given: name };
    }
    const name = pickFromPool(EN_POOLS.enFemale, exclude);
    return { name, surname: '', given: name };
}

/**
 * 지정한 언어·카테고리로 랜덤 이름 문자열을 즉시 생성한다 (AI 호출 없음).
 */
export function generateName(lang = 'kr', subMode = 'modern_f', recentList = []) {
    return generateNameResult(lang, subMode, recentList).name;
}

// ── 한글 이름 맞춤 성씨 추천 엔진 ────────────────────────────────────────────────

function describeGivenPhonetics(given) {
    const chars = [...given];
    const G = chars.map(analyzeHangulSyllable);
    const G1 = G[0];
    const G2 = G[1] || null;

    if (G.length === 1) {
        return G1.hasJong
            ? `${given} · 외자 이름(${G1.jongRep}받침) → 리듬 균형을 맞추는 울림·복성 성씨 조화`
            : `${given} · 외자 이름(무받침) → 중심을 잡아주는 울림받침·복성 성씨 조화`;
    }
    if (G.length >= 3) {
        return `${given} · ${G.length}음절 이름 → 전체 호흡이 가벼운 단성 성씨 조화`;
    }

    const jongCount = (G1.hasJong ? 1 : 0) + (G2.hasJong ? 1 : 0);
    if (G1.cho === 'ㅇ') {
        return `${given} · 모음 시작 이름 → 연음 뭉개짐 없는 무받침·ㅇ받침 성씨 조화`;
    }
    if (G1.cho === 'ㄹ') {
        return `${given} · ㄹ초성 이름 → 유음·비음 왜곡 없는 무받침·ㄹ받침 성씨 조화`;
    }
    if (jongCount === 2) {
        const sibilantHint = G1.isSibilant && G2.isSibilant;
        return `${given} · 받침 2개(${G1.jongRep}·${G2.jongRep})${sibilantHint ? ' · 치찰음 초성' : ''} → 울림/무받침${sibilantHint ? '·비치찰' : ''} 성씨 조화`;
    }
    if (jongCount === 0) {
        return `${given} · 무받침 이름 → 첫 음절 중심을 잡아주는 울림받침 성씨 조화`;
    }
    if (G1.hasJong && !G2.hasJong) {
        return `${given} · [받침+무] 교차 리듬 → 가벼운 무받침·이종 울림받침 성씨 조화`;
    }
    return `${given} · [무+받침] 리듬 → 첫박 울림 또는 맑은 무받침 성씨 조화`;
}

/**
 * 5차원 음운 조화 점수제 (받침 리듬·음절 경계 음운 변동·초성 조음 위치·모음 대비·친숙도)
 */
export function scoreKoreanSurnameForGiven(surname, given, tier, scope = 'balanced') {
    if (!isHarmoniousSurnameAndGiven(surname, given)) return null;
    const gChars = [...given];
    if (surname.length === 2 && gChars.length >= 3) return null;

    const sChar = surname[surname.length - 1];
    const S = analyzeHangulSyllable(sChar);
    const G = gChars.map(analyzeHangulSyllable);
    if (!S || G.some(item => !item)) return null;

    const G1 = G[0];
    const G2 = G[1] || null;
    const G3 = G[2] || null;

    let score = 55;
    const reasons = new Map();
    const addReason = (tag, weight) => {
        reasons.set(tag, Math.max(reasons.get(tag) || 0, weight));
    };

    // 1. 받침 리듬 & 울림도 균형
    if (!G2) {
        if (G1.hasJong) {
            if (S.hasJong && S.isSonorantJong) {
                score += S.jongRep !== G1.jongRep ? 15 : 10;
                addReason('울림조화', 14);
            } else if (!S.hasJong) {
                score += 13;
                addReason('리듬대비', 13);
            } else {
                score -= 6;
            }
        } else if (S.hasJong && S.isSonorantJong) {
            score += 16;
            addReason('울림중심', 15);
        } else if (!S.hasJong) {
            score -= 5;
        } else {
            score += 2;
        }
        if (surname.length === 2) {
            score += 8;
            addReason('복성균형', 14);
        }
        if (KR_STANDALONE_GIVEN_WORDS.has(`${surname}${given}`)) {
            score -= 12;
        }
    } else if (G1.hasJong && G2.hasJong) {
        if (S.hasJong && S.isSonorantJong) {
            score += 13;
            if (S.jongRep !== G1.jongRep && S.jongRep !== G2.jongRep) score += 3;
            else if (S.jongRep !== G1.jongRep) score += 1;
            addReason('울림조화', 14);
        } else if (!S.hasJong) {
            score += 13;
            addReason('무받침완화', 14);
        } else {
            score -= 16;
        }
    } else if (!G1.hasJong && !G2.hasJong) {
        if (S.hasJong && S.isSonorantJong) {
            score += 15;
            addReason('울림중심', 15);
        } else if (!S.hasJong) {
            score += 8;
            addReason('맑은흐름', 8);
        } else {
            score -= 4;
        }
    } else if (G1.hasJong && !G2.hasJong) {
        if (!S.hasJong) {
            score += 14;
            addReason('교차리듬', 14);
        } else if (S.isSonorantJong) {
            score += S.jongRep !== G1.jongRep ? 13 : 9;
            addReason('울림조화', 11);
        } else {
            score -= 8;
        }
    } else if (S.hasJong && S.isSonorantJong) {
        score += S.jongRep !== G2.jongRep ? 15 : 12;
        addReason('수미균형', 14);
    } else if (!S.hasJong) {
        score += 13;
        addReason('가벼운도입', 13);
    } else {
        score -= 6;
    }

    // 2. 음절 경계 음운 변동 (연음 뭉개짐·경음화·격음화·비음화)
    if (S.hasJong && S.jongRep === G1.cho) {
        score -= 8;
    }
    if (G1.cho === 'ㅇ') {
        if (S.jongRep === 'ㅇ') {
            score += 9;
            addReason('연음또렷', 12);
        } else if (!S.hasJong) {
            if (S.vowelBase === G1.vowelBase) score -= 15;
            else {
                score += 5;
                addReason('연음또렷', 9);
            }
        } else if (S.isSonorantJong) {
            score += 4;
        } else {
            score -= 15;
        }
    } else {
        if (S.isObstruentJong && 'ㄱㄷㅂㅅㅈ'.includes(G1.cho)) score -= 12;
        if (S.isObstruentJong && G1.cho === 'ㅎ') score -= 10;
        if (S.isObstruentJong && 'ㄴㅁㄹ'.includes(G1.cho)) score -= 10;
    }

    // 3. 초성 조음 위치 분산 & 치찰음 제어
    if (S.cho !== 'ㅇ' && S.cho === G1.cho) score -= 15;
    if (G2 && S.cho !== 'ㅇ' && S.cho === G2.cho) score -= 5;
    if (G1.isSibilant && G2?.isSibilant) {
        if (S.isSibilant) score -= 14;
        else {
            score += 9;
            addReason('초성분산', 10);
        }
    } else if (S.isSibilant && G1.isSibilant) {
        score -= 8;
    }

    if (S.choPlace !== 'null') {
        if (S.choPlace !== G1.choPlace && (!G2 || S.choPlace !== G2.choPlace) && (!G3 || S.choPlace !== G3.choPlace)) {
            score += 7;
            addReason('초성분산', 8);
        } else if (S.choPlace === G1.choPlace) {
            score -= 6;
        }
    } else if (G1.choPlace !== 'null') {
        score += 7;
        addReason('초성분산', 8);
    }

    // 4. 모음 대비 & 활음 충돌
    if (S.vowelBase === G1.vowelBase) score -= 6;
    if (G2 && S.vowelBase === G1.vowelBase && S.vowelBase === G2.vowelBase) score -= 8;
    if (S.vowelBase !== G1.vowelBase && (!G2 || S.vowelBase !== G2.vowelBase) && (!G3 || S.vowelBase !== G3.vowelBase)) {
        score += 8;
        addReason('모음대비', 8);
    }
    if (G2 && G1.vowelTone === G2.vowelTone && S.vowelTone !== G1.vowelTone) {
        score += 3;
        addReason('양음조화', 4);
    }
    if (S.hasWGlide && G1.hasWGlide) score -= 10;
    if (S.hasYGlide && G1.hasYGlide) score -= 10;

    // 5. 성씨 친숙도 & 명사 연상 보정
    const tierAdj = tier === 1 ? 6 : tier === 2 ? 4 : tier === 3 ? 1 : tier === 4 ? -8 : (surname === '어금' ? -6 : 2);
    score += tierAdj;
    if (KR_NOUN_PRONE_SURNAMES.has(surname)) {
        score -= scope === 'distinct' ? 6 : 12;
    }

    const topTags = [...reasons.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([tag]) => tag);

    return {
        surname,
        fullName: `${surname}${given}`,
        tier,
        score,
        tagText: topTags.length ? topTags.join('·') : '음운균형',
        syllable: S,
    };
}

function sortScoredCandidates(list, reroll) {
    if (!reroll) {
        return [...list].sort((a, b) => (b.score - a.score) || (a.tier - b.tier));
    }
    return list
        .map(item => ({ item, rank: item.score + (randomInt(7) - 3) }))
        .sort((a, b) => b.rank - a.rank)
        .map(entry => entry.item);
}

function pickDiverseFromBucket(candidates, maxToAdd, out, usedSurnames, choCount, rhymeCount, excludeSet, relaxLevel = 0) {
    let added = 0;
    const passes = excludeSet.size > 0 ? [false, true] : [false];

    for (const includeExcluded of passes) {
        for (const item of candidates) {
            if (added >= maxToAdd) return;
            if (usedSurnames.has(item.surname)) continue;
            const wasShown = excludeSet.has(item.surname);
            if (!includeExcluded && wasShown) continue;
            if (includeExcluded && !wasShown) continue;

            const cho = item.syllable.cho;
            const rhyme = `${item.syllable.vowelBase}:${item.syllable.jongRep}`;
            const maxCho = (cho === 'ㅇ' ? 2 : 1) + relaxLevel;
            const maxRhyme = 2 + relaxLevel;

            const cCnt = choCount.get(cho) || 0;
            const rCnt = rhymeCount.get(rhyme) || 0;
            if (cCnt >= maxCho || rCnt >= maxRhyme) continue;

            out.push(item);
            usedSurnames.add(item.surname);
            choCount.set(cho, cCnt + 1);
            rhymeCount.set(rhyme, rCnt + 1);
            added++;
        }
    }
}

/**
 * 입력된 한글 이름의 음운 구조를 분석해 가장 조화로운 성씨 조합 풀네임을 추천한다.
 * @param {string} rawGiven
 * @param {{ scope?: 'balanced'|'common'|'distinct', excludeSurnames?: string[], reroll?: boolean }} options
 */
export function recommendKoreanSurnames(rawGiven, options = {}) {
    const scope = options.scope === 'common' || options.scope === 'distinct' ? options.scope : 'balanced';
    const reroll = Boolean(options.reroll);
    const excludeSet = new Set(Array.isArray(options.excludeSurnames) ? options.excludeSurnames : []);
    const given = String(rawGiven ?? '').replace(/\s+/g, '');

    if (!given) {
        return { status: 'empty', given: '', summary: '', items: [], totalQualified: 0, canReroll: false };
    }
    if (/[ㄱ-ㅎㅏ-ㅣ]/.test(given)) {
        return {
            status: 'incomplete',
            given,
            message: '완성된 한글 이름을 입력해 주세요 (예: 성준, 서연, 솔)',
            items: [],
            totalQualified: 0,
            canReroll: false,
        };
    }
    if (!/^[가-힣]+$/.test(given) || given.length > 3) {
        return {
            status: 'invalid',
            given,
            message: '성씨를 붙일 1~3글자 한글 이름을 입력해 주세요.',
            items: [],
            totalQualified: 0,
            canReroll: false,
        };
    }

    const allScored = [];
    for (const tierGroup of KR_SURNAME_TIERS) {
        for (const surname of tierGroup.items) {
            const scored = scoreKoreanSurnameForGiven(surname, given, tierGroup.tier, scope);
            if (scored) allScored.push(scored);
        }
    }
    for (const doubleSurname of KR_DOUBLE_SURNAMES) {
        const scored = scoreKoreanSurnameForGiven(doubleSurname, given, 5, scope);
        if (scored) allScored.push(scored);
    }

    const buckets = [];
    if (scope === 'common') {
        buckets.push({
            max: 9,
            items: sortScoredCandidates(allScored.filter(x => x.tier <= 2 && x.score >= 72), reroll),
        });
    } else if (scope === 'distinct') {
        buckets.push({
            max: 6,
            items: sortScoredCandidates(allScored.filter(x => (x.tier === 3 || x.tier === 4) && x.score >= 68), reroll),
        });
        buckets.push({
            max: 3,
            items: sortScoredCandidates(allScored.filter(x => x.tier === 5 && x.score >= 70), reroll),
        });
    } else {
        buckets.push({
            max: 6,
            items: sortScoredCandidates(allScored.filter(x => x.tier <= 2 && x.score >= 74), reroll),
        });
        buckets.push({
            max: 3,
            items: sortScoredCandidates(allScored.filter(x => x.tier === 3 && x.score >= 72), reroll),
        });
    }

    const qualifiedPool = buckets.flatMap(b => b.items);
    const totalQualified = qualifiedPool.length;
    const selected = [];
    const usedSurnames = new Set();
    const choCount = new Map();
    const rhymeCount = new Map();

    for (const bucket of buckets) {
        pickDiverseFromBucket(bucket.items, bucket.max, selected, usedSurnames, choCount, rhymeCount, excludeSet, 0);
    }

    const totalTarget = Math.min(9, totalQualified);
    if (selected.length < totalTarget) {
        const orderedQualified = sortScoredCandidates(qualifiedPool, reroll);
        pickDiverseFromBucket(orderedQualified, totalTarget - selected.length, selected, usedSurnames, choCount, rhymeCount, excludeSet, 0);
        if (selected.length < Math.min(4, totalQualified)) {
            pickDiverseFromBucket(orderedQualified, Math.min(6, totalQualified) - selected.length, selected, usedSurnames, choCount, rhymeCount, excludeSet, 1);
        }
    }

    selected.sort((a, b) => b.score - a.score);

    // 최고점 대비 15점 이상 뒤처지는 하위 후보는 최소 5개를 보장하는 선에서 자연스럽게 제외 (가변 개수 품질 유지)
    const topScore = selected[0]?.score ?? 0;
    const minRelativeScore = topScore - 15;
    const finalItems = selected.filter((item, idx) => idx < 5 || item.score >= minRelativeScore);
    const qualifiedHighCount = qualifiedPool.filter(item => item.score >= minRelativeScore).length;

    return {
        status: 'ok',
        given,
        summary: describeGivenPhonetics(given),
        items: finalItems.map(({ surname, fullName, tier, score, tagText }) => ({
            surname,
            fullName,
            tier,
            score,
            tagText,
        })),
        totalQualified: Math.max(finalItems.length, qualifiedHighCount),
        canReroll: Math.max(finalItems.length, qualifiedHighCount) > finalItems.length,
    };
}

// ── 영어 본명 ↔ 애칭 양방향 검색 엔진 ─────────────────────────────────────────

const EN_NICK_BY_FULL = new Map();
const EN_FULL_BY_NICK = new Map();
const EN_NICK_SEARCH_INDEX = [];

(() => {
    const searchMap = new Map();
    const trackSearchName = (name, sex) => {
        const lower = name.toLowerCase();
        const prev = searchMap.get(lower);
        if (!prev) {
            searchMap.set(lower, { name, lower, sex });
        } else if (prev.sex && prev.sex !== sex) {
            prev.sex = '';
        }
    };

    for (const [name, sex, rawNicks] of EN_NICKNAME_ENTRIES) {
        const nicks = [...new Set(rawNicks)];
        EN_NICK_BY_FULL.set(name.toLowerCase(), { name, sex, nicks });
        trackSearchName(name, sex);

        for (const nick of nicks) {
            const lowerNick = nick.toLowerCase();
            let list = EN_FULL_BY_NICK.get(lowerNick);
            if (!list) {
                list = [];
                EN_FULL_BY_NICK.set(lowerNick, list);
            }
            if (!list.some(entry => entry.name === name)) {
                list.push({ name, sex });
            }
            trackSearchName(nick, sex);
        }
    }

    for (const list of EN_FULL_BY_NICK.values()) {
        list.sort((a, b) => a.name.localeCompare(b.name));
    }
    EN_NICK_SEARCH_INDEX.push(
        ...[...searchMap.values()].sort((a, b) => a.name.localeCompare(b.name))
    );
})();

/**
 * 영어 이름 ↔ 애칭 양방향 오프라인 조회.
 * @param {string} rawQuery
 */
export function lookupEnglishNicknames(rawQuery) {
    const query = String(rawQuery ?? '').trim();
    const q = query.toLowerCase();
    if (!q) {
        return { query: '', isEmpty: true, asFull: null, asNick: [], suggestions: [] };
    }

    const fullEntry = EN_NICK_BY_FULL.get(q);
    const asFull = fullEntry ? { name: fullEntry.name, sex: fullEntry.sex, items: fullEntry.nicks } : null;
    const asNick = EN_FULL_BY_NICK.get(q) || [];

    let suggestions = [];
    if (!asFull && asNick.length === 0 && q.length >= 2) {
        const prefix = [];
        const substr = [];
        for (const entry of EN_NICK_SEARCH_INDEX) {
            if (entry.lower.startsWith(q)) prefix.push({ name: entry.name, sex: entry.sex });
            else if (entry.lower.includes(q)) substr.push({ name: entry.name, sex: entry.sex });
        }
        suggestions = [...prefix, ...substr].slice(0, 24);
    }

    return { query, isEmpty: false, asFull, asNick, suggestions };
}

// ─────────────────────────────────────────────────────────────────────────
// 참고 및 출처
// - /goto, /message-button 기능 일부는 SillyTavern-LALib(@LenAnderson) 확장 프로그램의
//   /message-move 로직(DOM 클릭 방식)을 참고했습니다. (※ /move는 현재 배열+DOM 직접 패치
//   방식으로 완전히 새로 구현되어 있어 이 DOM 클릭 방식을 더 이상 사용하지 않습니다)
//   https://github.com/LenAnderson/SillyTavern-LALib
// - /finds, /change, 빠른수정(드래그 필) 기능에 쓰인 텍스트 선택 하이라이팅은
//   bookmark(@ring***) 확장 프로그램에서 영감을 받았습니다.
//
// Credits
// - Part of the /goto and /message-button logic (DOM-click based) was adapted from the
//   /message-move command of the SillyTavern-LALib extension (@LenAnderson). (Note: /move
//   has since been fully reimplemented using direct array+DOM patching and no longer uses
//   this DOM-click technique.)
//   https://github.com/LenAnderson/SillyTavern-LALib
// - The text-selection highlighting used in /finds, /change, and the quick-replace
//   (drag pill) feature was inspired by the bookmark extension (@ring***).
// ─────────────────────────────────────────────────────────────────────────
import { applyWsHlColor, applyWsHlCurColor, applyWsQrBtnStyle, initMoveSnapshotClearing } from './state.js';
import { registerBasicCommands } from './commands-basic.js';
import { registerFindsChangeCommands } from './finds-change.js';
import { initDragTools } from './drag-tools.js';
import { registerDellCommand, initEnhancedDelete } from './enhanced-delete.js';
import { initTextboxSearch } from './textbox-search.js';
import { initSticky, initStickypad } from './sticky.js';
import { registerHiddenSwipedCommands, initHideAlarmWatcher } from './hidden-swiped.js';
import { registerConvertCommand } from './convert.js';
import { registerEditModeCommand } from './edit-settings.js';
import { registerFempovQuickAuCommands } from './fempov-quickau.js';
import { registerFontCommands } from './font-tools.js';
import { registerDifferenceCommands } from './difference.js';
import { registerNamingCommands } from './naming.js';
import { registerRestoreCommand, initRestoreWatcher } from './restore.js';
import { initUiGuards } from './ui-guards.js';
import { initQrSubmenuPortal } from './qr-submenu-portal.js';
import { initGlobalSlashAutoComplete } from './slash-autocomplete.js';

// ─── Panel CSS ────────────────────────────────────────────────────────────
function injectThemeCSS() {
    if (document.getElementById('ws-theme-vars')) return;
    const s = document.createElement('style'); s.id = 'ws-theme-vars';
    s.textContent = `
        :root {
            --ws-panel:#ffffff; --ws-panel2:#f9f9f9; --ws-panel3:#ffffff;
            --ws-text:#4a4a4a; --ws-text2:#999999; --ws-border:#e8e8e8;
            --ws-radius:12px;
            --ws-hl-color: rgba(177,224,179,0.9);
            --ws-hl-cur-bg: rgba(0,0,0,0.75); --ws-hl-cur-color: #ffffff;
            --ws-pin-color: #e65751;
            --ws-delete-overlay: rgba(255,120,120,0.18);
            --ws-dell-overlay: rgba(100,180,255,0.22);
            /* 드래그 필 클릭 지점 대비 오프셋 */
            --ws-pill-offset-x: 20px; --ws-pill-offset-y: 70px;
            /* 스티키 노트 기본 색 폴백 */
            --ws-sticky-color: #FEF2B5;
            --ws-sticky-opacity: 1;
        }
        .ws-btn { padding:5px 12px; border-radius:8px; border:1px solid var(--ws-border);
            background:var(--ws-panel2); color:var(--ws-text); cursor:pointer; font-size:13px;
            font-family:inherit; font-weight:500; transition:all 0.15s;
            box-shadow:0 1px 2px rgba(0,0,0,0.02); white-space:nowrap; flex-shrink:0; }
        .ws-btn:hover  { filter:brightness(0.95); border-color:var(--ws-text2); }
        .ws-btn:active { filter:brightness(0.9); transform:translateY(1px); box-shadow:none; }
        .ws-btn-accent { background:var(--ws-panel); font-weight:600; border:1px solid var(--ws-border); }
        .ws-btn-accent:hover { background:var(--ws-panel2); }
        .ws-input { width:100%; box-sizing:border-box; padding:8px 12px; border-radius:8px;
            border:1px solid var(--ws-border); background:var(--ws-panel); color:var(--ws-text);
            font-size:13px; font-family:inherit; outline:none; transition:border-color 0.15s;
            box-shadow:inset 0 1px 2px rgba(0,0,0,0.01); }
        .ws-input:focus { border-color:var(--ws-text2); }
        .ws-input::placeholder { color:var(--ws-text2); opacity:0.75; }
        .ws-range-input { color:var(--ws-text2); }
        .ws-range-input::placeholder { color:var(--ws-text2); opacity:0.75; }
        .ws-panel-body::-webkit-scrollbar, .ws-thin-scroll::-webkit-scrollbar { width:5px; }
        .ws-panel-body::-webkit-scrollbar-track, .ws-thin-scroll::-webkit-scrollbar-track { background:transparent; }
        .ws-panel-body::-webkit-scrollbar-thumb, .ws-thin-scroll::-webkit-scrollbar-thumb {
            background-color: rgba(120,120,120,0.35);
            border-radius: 999px;
        }
        .ws-panel-body, .ws-thin-scroll { scrollbar-width: thin; scrollbar-color: rgba(120,120,120,0.35) transparent; }
        /* 호버/선택 박스와 스크롤바 간 여백 확보 */
        .ws-thin-scroll { padding-right: 10px; }
        .ws-result-item { padding:6px 10px; border-radius:8px; cursor:pointer; margin-bottom:6px;
            border:1px solid transparent; background:var(--ws-panel); color:var(--ws-text);
            transition:all 0.15s; font-size:12px; line-height:1.4; }
        @media (hover: hover) {
            .ws-result-item:hover { background:var(--ws-panel2); border-color:var(--ws-border); }
        }
        .ws-result-item.active { background:var(--ws-panel2); border-color:var(--ws-border); font-weight:600; }
        .ws-label { display:flex; align-items:center; gap:6px; cursor:pointer; font-size:12px; color:var(--ws-text); }
        input[type=checkbox].ws-check { width:14px; height:14px; margin:0; flex-shrink:0; }

        /* ── 검색 하이라이트 CSS ─────────────────────────────────────────── */
        #chat.ws-hl-active {
            position: relative !important;
            z-index: 999991 !important;
            background: transparent !important;
        }
        #chat .mes_text mark[data-ws-g] {
            background: var(--ws-hl-color) !important;
            color: inherit !important;
            padding: 1px 1px !important;
            cursor: pointer;
            -webkit-tap-highlight-color: transparent;
        }
        #chat .mes_text mark[data-ws-g].ws-hl-cur,
        #chat .mes_text mark[data-ws-qr].ws-hl-cur {
            background: var(--ws-hl-cur-bg) !important;
            color: var(--ws-hl-cur-color) !important;
            font-weight: bold !important;
            padding: 0.5px 1px !important;
        }
        /* 메시지 삭제 선택 오버레이 (기본 소프트 레드 / /dell 블루) */
        #chat .mes.selected,
        #chat .mes.last_mes.selected {
            background-color: var(--ws-delete-overlay) !important;
        }
        body.ws-dell-active #chat .mes.selected,
        body.ws-dell-active #chat .mes.last_mes.selected {
            background-color: var(--ws-dell-overlay) !important;
        }
        body.ws-dell-active.ws-dell-range #chat .mes.selected,
        body.ws-dell-active.ws-dell-range #chat .mes.last_mes.selected {
            background-color: var(--ws-delete-overlay) !important;
        }

        /* 삭제 확인 버튼을 일반 테마 메뉴 버튼 스타일로 통일 */
        #dialogue_del_mes_ok {
            background-color: var(--SmartThemeBlurTintColor) !important;
            color: var(--SmartThemeBodyColor) !important;
            border: 1px solid var(--SmartThemeBorderColor) !important;
        }
        #dialogue_del_mes_ok:hover {
            filter: brightness(1.1);
        }
        /* 연속 탭 시 iOS 더블탭 확대 방지 */
        #chat .mes {
            touch-action: manipulation;
        }

        /* ── 드래그 필 (커스텀 CSS 오버라이드 허용) ────────────────────── */
        .ws-drag-pill {
            position: fixed;
            z-index: 999999;
            display: flex;
            align-items: center;
            gap: 20px;
            user-select: none;
            color: var(--ws-text);
            font-size: 14px;
            padding: 4px 2px;
            white-space: nowrap;
        }
        .ws-drag-pill-icon {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
        }
        .ws-drag-pill-icon i {
            font-size: 12px;
        }

        /* ── 삭제모드 보조 버튼 (ST 테마 변수 연동) ─────────────────────── */
        .ws-stitch-btn {
            position: relative;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 0 12px;
            margin-left: 8px;
            box-sizing: border-box;
            min-width: 2.8em;
            background: transparent;
            border: 1px solid var(--SmartThemeBorderColor, var(--ws-border));
            border-radius: 10px;
            color: var(--SmartThemeBodyColor, var(--ws-text));
            font-size: inherit;
            font-family: inherit;
            cursor: pointer;
            vertical-align: middle;
            user-select: none;
        }
        @media (max-width: 480px) {
            .ws-stitch-btn {
                padding: 0 8px;
                min-width: 2.4em;
            }
        }
        #ws-del-batch-btn,
        #ws-del-clear-btn {
            min-width: 4.2em;
            text-align: center;
        }
        @media (max-width: 480px) {
            #ws-del-batch-btn,
            #ws-del-clear-btn {
                min-width: 3.6em;
            }
        }
        .ws-stitch-btn::before {
            content: '';
            position: absolute;
            inset: 3px;
            border: 1px dashed var(--SmartThemeBorderColor, var(--ws-border));
            border-radius: 7px;
            pointer-events: none;
            opacity: 0.6;
        }
        .ws-stitch-btn:active { opacity: 0.7; }
        .ws-stitch-btn.armed {
            background: var(--SmartThemeBlurTintColor, rgba(0,0,0,0.08));
            filter: brightness(0.96);
        }

        /* ── 팝업 텍스트박스 찾기/바꾸기 오버레이 ───────────────────────── */
        .ws-textbox-overlay mark {
            background: transparent !important;
            color: transparent !important;
            padding: 0 !important;
            text-decoration-line: underline !important;
            text-decoration-style: solid !important;
            text-decoration-color: var(--ws-pin-color, #e65751) !important;
            text-decoration-thickness: 1px !important;
            text-underline-offset: 2px !important;
            text-decoration-skip-ink: none !important;
            pointer-events: auto !important;
            cursor: pointer !important;
        }
        .ws-textbox-overlay mark.ws-tb-cur {
            background: rgba(230, 87, 81, 0.22) !important;
            border-radius: 2px !important;
            text-decoration-style: solid !important;
            text-decoration-thickness: 1px !important;
            text-decoration-color: #ff3b30 !important;
        }
        /* ── 텍스트박스 플로팅 액션 바 (스냅샷 + 검색) ───────────────────── */
        html body #ws-tb-float-btn.popup.ws-tb-float-bar {
            display: none;
            flex-direction: row !important;
            flex-wrap: nowrap !important;
            align-items: center !important;
            justify-content: flex-end !important;
            gap: 4px !important;
            width: auto !important;
            height: auto !important;
            max-width: none !important;
            max-height: none !important;
            min-width: 0 !important;
            min-height: 0 !important;
            background: transparent !important;
            background-color: transparent !important;
            background-image: none !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
        }
        .ws-tb-float-bar {
            position: fixed;
            z-index: 999990;
            display: none;
            flex-direction: row;
            flex-wrap: nowrap;
            align-items: center;
            gap: 4px;
            opacity: 0;
            transform: scale(0.85);
            transition: opacity 0.15s ease, transform 0.15s ease;
            pointer-events: auto;
        }
        html body #ws-tb-float-btn.popup.ws-tb-float-bar.ws-tb-float-visible,
        .ws-tb-float-bar.ws-tb-float-visible {
            display: flex !important;
            flex-direction: row !important;
            flex-wrap: nowrap !important;
            opacity: 1 !important;
            transform: scale(1) !important;
        }
        .ws-tb-float-trigger {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 23px;
            height: 23px;
            flex-shrink: 0;
            box-sizing: border-box;
            padding: 0;
            margin: 0;
            border: 1px solid var(--SmartThemeBorderColor, rgba(140,140,140,0.35));
            border-radius: 6px;
            background: var(--SmartThemeBlurTintColor, rgba(30, 30, 30, 0.85));
            -webkit-backdrop-filter: blur(8px) saturate(1.2);
            backdrop-filter: blur(8px) saturate(1.2);
            color: var(--SmartThemeBodyColor, var(--ws-text, #eee));
            cursor: pointer;
            user-select: none;
            -webkit-user-select: none;
            touch-action: manipulation;
            -webkit-tap-highlight-color: transparent;
            transition: transform 0.12s ease, background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
            box-shadow: 0 1px 5px rgba(0,0,0,0.25);
        }
        .ws-tb-float-trigger:hover {
            background: var(--SmartThemeBlurTintColor, rgba(50, 50, 50, 0.95));
            box-shadow: 0 2px 8px rgba(0,0,0,0.35);
            transform: scale(1.08);
        }
        .ws-tb-float-trigger:active {
            transform: scale(0.92);
            opacity: 0.9;
        }
        .ws-tb-float-trigger.ws-tb-snap-saved {
            background: var(--SmartThemeBlurTintColor, rgba(30, 30, 30, 0.85));
            background: color-mix(in srgb, var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7)))) 24%, var(--SmartThemeBlurTintColor, rgba(30, 30, 30, 0.85)));
            border-color: var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7))));
            color: var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7))));
            box-shadow: 0 0 0 1px color-mix(in srgb, var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7)))) 38%, transparent), 0 1px 5px rgba(0,0,0,0.25);
        }
        .ws-tb-float-trigger.ws-tb-snap-saved:hover {
            background: var(--SmartThemeBlurTintColor, rgba(50, 50, 50, 0.95));
            background: color-mix(in srgb, var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7)))) 36%, var(--SmartThemeBlurTintColor, rgba(30, 30, 30, 0.9)));
            border-color: var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7))));
            color: var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7))));
        }
        .ws-tb-float-trigger i {
            font-size: 10px;
            pointer-events: none;
            color: inherit;
        }
        @supports (-webkit-touch-callout: none) {
            .ws-tb-float-trigger {
                -webkit-backdrop-filter: blur(10px) saturate(1.1);
            }
        }

        /* ── 스티키 노트 (글꼴은 :where()로 커스텀 CSS 오버라이드 허용) ──── */
        :where(#ws-sticky-panel textarea) {
            font-family: inherit;
            font-size: 13px;
            line-height: 1.5;
        }
        #ws-sticky-panel {
            position: fixed;
            background: var(--ws-sticky-color);
            opacity: var(--ws-sticky-opacity, 1);
            border: 1px solid rgba(0,0,0,0.08);
            border-radius: 10px;
            color: #3f3f3f;
            overflow: hidden;
        }
        #ws-sticky-panel .ws-sticky-dragbar {
            position: absolute;
            top: 0; left: 0; right: 0;
            height: 28px;
            display: flex;
            align-items: center;
            justify-content: flex-end;
            gap: 2px;
            padding: 0 5px;
            cursor: grab;
            touch-action: none;
            box-sizing: border-box;
            z-index: 1;
        }
        #ws-sticky-panel .ws-sticky-icon-btn,
        #ws-sticky-panel .ws-sticky-icon-btn i {
            color: rgba(63,63,63,0.35) !important;
        }
        #ws-sticky-panel .ws-sticky-icon-btn {
            background: transparent;
            border: none;
            font-size: 12px;
            cursor: pointer;
            width: 22px;
            height: 22px;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 6px;
            padding: 0;
            flex-shrink: 0;
            /* 평소엔 숨겨두고, 패널을 사용 중일 때(.ws-sticky-active)만 부드럽게 드러남 */
            opacity: 0;
            pointer-events: none;
            transition: opacity 0.15s ease;
        }
        #ws-sticky-panel.ws-sticky-active .ws-sticky-icon-btn {
            opacity: 1;
            pointer-events: auto;
        }
        #ws-sticky-panel .ws-sticky-icon-btn:hover,
        #ws-sticky-panel .ws-sticky-icon-btn:hover i {
            background: rgba(0,0,0,0.07);
            color: rgba(63,63,63,0.9) !important;
        }
        #ws-sticky-panel .ws-sticky-icon-btn.ws-sticky-icon-active,
        #ws-sticky-panel .ws-sticky-icon-btn.ws-sticky-icon-active i {
            background: rgba(0,0,0,0.12);
            color: rgba(63,63,63,0.95) !important;
        }
        #ws-sticky-panel textarea {
            position: absolute;
            inset: 0;
            resize: none;
            border: none !important;
            outline: none;
            background: transparent !important;
            color: inherit;
            padding: 32px 14px 14px;
            box-sizing: border-box;
            width: 100%;
            height: 100%;
        }
        #ws-sticky-panel .ws-sticky-preview {
            position: absolute;
            inset: 0;
            padding: 32px 14px 14px;
            box-sizing: border-box;
            width: 100%;
            height: 100%;
            overflow-y: auto;
            color: inherit;
            font: inherit;
            line-height: 1.5;
            white-space: pre-wrap;
            word-break: break-word;
        }
        #ws-sticky-panel .ws-sticky-preview .ws-sticky-codeblock {
            position: relative;
            background: rgba(0,0,0,0.06);
            border: 1px solid rgba(0,0,0,0.09);
            border-radius: 8px;
            margin: 0.6em 0;
            padding: 10px 36px 10px 12px;
            overflow-x: auto;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
            box-shadow: inset 0 1px 3px rgba(0,0,0,0.02);
        }
        #ws-sticky-panel .ws-sticky-preview .ws-sticky-codeblock code {
            background: transparent; padding: 0; white-space: pre; font-size: 0.88em; font-family: inherit;
        }
        #ws-sticky-panel .ws-sticky-preview .ws-sticky-code-copy {
            position: absolute; top: 6px; right: 6px; background: rgba(0,0,0,0.08); border: none;
            border-radius: 6px; width: 24px; height: 24px; cursor: pointer; color: inherit;
            display: flex; align-items: center; justify-content: center; font-size: 11px; padding: 0;
            transition: all 0.15s;
        }
        #ws-sticky-panel .ws-sticky-preview .ws-sticky-code-copy:hover {
            background: rgba(0,0,0,0.18);
            transform: scale(1.05);
        }


        /* ── /difference 비교 패널 스타일 ─────────────────────────────────── */
        .ws-panel input,
        .ws-panel textarea,
        .ws-diff-textarea {
            -webkit-user-select: text !important;
            user-select: text !important;
        }
        .ws-diff-textarea {
            flex: 1;
            width: 100%;
            height: 100%;
            min-height: 0;
            box-sizing: border-box;
            resize: none;
            border: 1px solid var(--ws-border, #e8e8e8);
            border-radius: 6px;
            background: var(--ws-panel2, #f9f9f9);
            color: var(--ws-text);
            padding: 10px 12px;
            font-family: inherit;
            font-size: 13px;
            line-height: 1.5;
            outline: none;
            white-space: pre-wrap;
            word-break: break-word;
        }
        .ws-diff-textarea:focus {
            border-color: #bbbbbb;
            background: var(--ws-panel3, #ffffff);
        }
        .ws-diff-locked-card {
            flex: 1;
            display: flex;
            flex-direction: column;
            min-height: 0;
            width: 100%;
            height: 100%;
            box-sizing: border-box;
            border: 1px solid var(--ws-border, #e8e8e8);
            border-radius: 6px;
            background: var(--ws-panel2, #f9f9f9);
            overflow: hidden;
        }
        .ws-diff-locked-header {
            padding: 6px 10px;
            font-size: 11.5px;
            font-weight: 600;
            color: var(--ws-text2);
            background: rgba(0,0,0,0.03);
            border-bottom: 1px solid var(--ws-border, #e8e8e8);
            display: flex;
            align-items: center;
            gap: 6px;
            flex-shrink: 0;
        }
        .ws-diff-locked-body {
            flex: 1;
            min-height: 0;
            overflow-y: auto;
            padding: 10px 12px;
            font-size: 13px;
            line-height: 1.5;
            white-space: pre-wrap;
            word-break: break-word;
            color: var(--ws-text);
            -webkit-user-select: text !important;
            user-select: text !important;
        }
        mark.ws-diff-del {
            background: rgba(248, 113, 113, 0.36);
            color: inherit;
            border-radius: 3px;
            padding: 0 2px;
            box-shadow: inset 0 -1px 0 rgba(220, 38, 38, 0.32);
        }
        mark.ws-diff-add {
            background: rgba(74, 222, 128, 0.36);
            color: inherit;
            border-radius: 3px;
            padding: 0 2px;
            box-shadow: inset 0 -1px 0 rgba(22, 163, 74, 0.32);
        }
        .ws-diff-toolbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 6px 2px 8px;
            font-size: 11.5px;
            flex-shrink: 0;
            user-select: none;
            gap: 8px;
            flex-wrap: wrap;
        }
        .ws-diff-stats {
            color: var(--ws-text2);
            font-size: 11.5px;
            display: flex;
            align-items: center;
            gap: 6px;
            flex-wrap: wrap;
        }
        .ws-diff-pill-del {
            display: inline-flex;
            align-items: center;
            gap: 3px;
            padding: 1px 7px;
            border-radius: 999px;
            font-weight: 600;
            font-size: 11px;
            background: rgba(239, 68, 68, 0.12);
            color: #c62828;
            border: 1px solid rgba(239, 68, 68, 0.28);
        }
        .ws-diff-pill-add {
            display: inline-flex;
            align-items: center;
            gap: 3px;
            padding: 1px 7px;
            border-radius: 999px;
            font-weight: 600;
            font-size: 11px;
            background: rgba(34, 197, 94, 0.13);
            color: #15803d;
            border: 1px solid rgba(34, 197, 94, 0.30);
        }
        .ws-diff-controls {
            display: flex;
            align-items: center;
            gap: 5px;
            flex-wrap: wrap;
            margin-left: auto;
        }
        .ws-diff-seg {
            display: inline-flex;
            align-items: stretch;
            height: 24px;
            box-sizing: border-box;
            border: 1px solid var(--ws-border);
            border-radius: 6px;
            overflow: hidden;
            background: var(--ws-panel2);
        }
        .ws-diff-seg button {
            border: none;
            background: transparent;
            color: var(--ws-text2);
            font-size: 11px;
            font-family: inherit;
            font-weight: 500;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            height: 100%;
            min-height: 0;
            margin: 0;
            padding: 0 9px;
            line-height: 1;
            box-sizing: border-box;
            white-space: nowrap;
            cursor: pointer;
            transition: background 0.12s, color 0.12s;
        }
        .ws-diff-seg button.active {
            background: var(--ws-panel);
            color: var(--ws-text);
            font-weight: 600;
            box-shadow: inset 0 0 0 1px rgba(0,0,0,0.06);
        }
        .ws-btn.ws-diff-ctrl-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            height: 24px;
            min-height: 0;
            margin: 0;
            padding: 0 8px;
            font-size: 11px;
            line-height: 1;
            border-radius: 6px;
            box-sizing: border-box;
            white-space: nowrap;
        }
        .ws-diff-cell.is-inline-editable,
        .ws-diff-unified-row.is-inline-editable {
            cursor: pointer;
            touch-action: manipulation;
        }
        .ws-diff-cell.is-inline-editing,
        .ws-diff-unified-row.is-inline-editing {
            cursor: default;
        }
        .ws-diff-inline-wrap {
            display: flex;
            flex-direction: column;
            gap: 5px;
            width: 100%;
            box-sizing: border-box;
            padding: 2px 0;
        }
        .ws-diff-inline-ta {
            width: 100%;
            min-height: 54px;
            box-sizing: border-box;
            padding: 6px 8px;
            border: 1px solid #6366f1;
            border-radius: 6px;
            background: var(--ws-panel);
            color: var(--ws-text);
            font-family: inherit;
            font-size: 12px;
            line-height: 1.5;
            resize: vertical;
            outline: none;
            white-space: pre-wrap;
            word-break: break-word;
        }
        .ws-diff-inline-bar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            flex-wrap: wrap;
        }
        .ws-diff-inline-hint {
            font-size: 10.5px;
            color: var(--ws-text2);
        }
        .ws-diff-inline-actions {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            margin-left: auto;
        }
        .ws-diff-inline-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            height: 22px;
            min-height: 0;
            margin: 0;
            padding: 0 8px;
            box-sizing: border-box;
            border-radius: 5px;
            border: 1px solid var(--ws-border);
            background: var(--ws-panel2);
            color: var(--ws-text);
            font-family: inherit;
            font-size: 11px;
            font-weight: 500;
            cursor: pointer;
        }
        .ws-diff-inline-btn.primary {
            background: #6366f1;
            border-color: #6366f1;
            color: #fff;
        }
        .ws-diff-table {
            flex: 1;
            overflow-y: auto;
            background: var(--ws-panel);
            display: flex;
            flex-direction: column;
            padding: 6px;
            gap: 4px;
        }
        .ws-diff-row {
            display: flex;
            gap: 6px;
            align-items: stretch;
            min-width: 0;
            flex-shrink: 0;
        }
        .ws-diff-cell {
            flex: 1;
            min-width: 0;
            box-sizing: border-box;
            display: flex;
            align-items: stretch;
            border-radius: 6px;
            overflow: hidden;
            border: 1px solid rgba(0, 0, 0, 0.06);
            background: var(--ws-panel);
        }
        .ws-diff-cell.is-del {
            background: #fff1f2;
            border-color: rgba(239, 68, 68, 0.28);
        }
        .ws-diff-cell.is-add {
            background: #f0fdf4;
            border-color: rgba(34, 197, 94, 0.30);
        }
        .ws-diff-cell.is-eq {
            background: rgba(0, 0, 0, 0.014);
            border-color: rgba(0, 0, 0, 0.05);
        }
        .ws-diff-gutter {
            display: flex;
            align-items: flex-start;
            justify-content: flex-end;
            gap: 4px;
            flex-shrink: 0;
            padding: 6px 6px 6px 5px;
            font-size: 11px;
            line-height: 1.55;
            font-variant-numeric: tabular-nums;
            color: var(--ws-text2);
            background: rgba(0, 0, 0, 0.025);
            border-right: 1px solid rgba(0, 0, 0, 0.06);
            user-select: none;
        }
        .ws-diff-cell.is-del .ws-diff-gutter {
            background: rgba(239, 68, 68, 0.13);
            border-right-color: rgba(239, 68, 68, 0.22);
            color: #b91c1c;
        }
        .ws-diff-cell.is-add .ws-diff-gutter {
            background: rgba(34, 197, 94, 0.14);
            border-right-color: rgba(34, 197, 94, 0.24);
            color: #15803d;
        }
        .ws-diff-ln {
            min-width: 22px;
            text-align: right;
            opacity: 0.78;
        }
        .ws-diff-sign {
            width: 10px;
            text-align: center;
            font-weight: 700;
        }
        .ws-diff-code {
            flex: 1;
            min-width: 0;
            padding: 6px 9px;
            font-size: 13px;
            line-height: 1.55;
            white-space: pre-wrap;
            word-break: break-word;
            color: var(--ws-text);
            -webkit-user-select: text;
            user-select: text;
        }
        .ws-diff-cell-spacer {
            background: repeating-linear-gradient(
                -45deg,
                rgba(128, 128, 128, 0.035),
                rgba(128, 128, 128, 0.035) 6px,
                rgba(128, 128, 128, 0.085) 6px,
                rgba(128, 128, 128, 0.085) 12px
            );
            border: 1px dashed rgba(140, 140, 140, 0.25);
        }
        .ws-diff-unified-row {
            display: flex;
            align-items: stretch;
            min-width: 0;
            flex-shrink: 0;
            border-radius: 6px;
            overflow: hidden;
            border: 1px solid rgba(0, 0, 0, 0.06);
            background: rgba(0, 0, 0, 0.012);
        }
        .ws-diff-unified-row.is-del {
            background: #fff1f2;
            border-color: rgba(239, 68, 68, 0.28);
        }
        .ws-diff-unified-row.is-add {
            background: #f0fdf4;
            border-color: rgba(34, 197, 94, 0.30);
        }
        .ws-diff-unified-row .ws-diff-gutter {
            gap: 5px;
            padding: 6px 7px;
        }
        .ws-diff-unified-row.is-del .ws-diff-gutter {
            background: rgba(239, 68, 68, 0.13);
            border-right-color: rgba(239, 68, 68, 0.22);
            color: #b91c1c;
        }
        .ws-diff-unified-row.is-add .ws-diff-gutter {
            background: rgba(34, 197, 94, 0.14);
            border-right-color: rgba(34, 197, 94, 0.24);
            color: #15803d;
        }
        .ws-diff-fold-bar {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            padding: 4px 10px;
            border-radius: 6px;
            border: 1px dashed var(--ws-border);
            background: var(--ws-panel2);
            color: var(--ws-text2);
            font-size: 11px;
            cursor: pointer;
            flex-shrink: 0;
            transition: background 0.12s, color 0.12s;
        }
        .ws-diff-fold-bar:hover {
            background: var(--ws-panel3);
            color: var(--ws-text);
        }
        .ws-diff-row-flash {
            box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.45);
            border-radius: 7px;
        }
        .ws-diff-step-pill {
            display: inline-flex;
            align-items: center;
            padding: 1px 8px;
            border-radius: 999px;
            font-size: 11px;
            font-weight: 600;
            background: rgba(245, 158, 11, 0.13);
            color: #b45309;
            border: 1px solid rgba(245, 158, 11, 0.32);
            white-space: nowrap;
            max-width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .ws-diff-review-footer {
            display: none;
            align-items: center;
            justify-content: space-between;
            gap: 8px 12px;
            flex-wrap: wrap;
            padding: 10px 2px 0;
            flex-shrink: 0;
            user-select: none;
        }
        .ws-diff-review-hint {
            font-size: 11.5px;
            color: var(--ws-text2);
            display: inline-flex;
            align-items: center;
            gap: 5px;
            min-width: 0;
        }
        .ws-diff-review-actions {
            display: flex;
            align-items: center;
            gap: 6px;
            margin-left: auto;
            flex-wrap: wrap;
        }
        .ws-diff-review-skip,
        .ws-diff-review-apply,
        .ws-diff-review-apply-a,
        .ws-diff-review-refine,
        .ws-diff-review-danger {
            padding: 5px 12px;
            font-size: 12px;
            height: 29px;
            border-radius: 7px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 5px;
        }
        .ws-diff-req-toggle {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 2px 8px;
            height: 22px;
            font-size: 11px;
            border-radius: 999px;
            font-weight: 500;
            color: var(--ws-text2);
        }
        .ws-diff-req-toggle.is-open {
            background: color-mix(in srgb, var(--SmartThemeQuoteColor, #4f8ef7) 14%, transparent);
            border-color: color-mix(in srgb, var(--SmartThemeQuoteColor, #4f8ef7) 45%, transparent);
            color: var(--SmartThemeQuoteColor, var(--ws-text));
            font-weight: 600;
        }
        .ws-diff-request-drawer,
        .ws-diff-refine-drawer {
            display: none;
            flex-direction: column;
            gap: 6px;
            padding: 8px 10px;
            border-radius: 8px;
            border: 1px solid var(--ws-border);
            background: var(--ws-panel2);
            flex-shrink: 0;
        }
        .ws-diff-request-drawer {
            margin-bottom: 6px;
        }
        .ws-diff-refine-drawer {
            margin-top: 8px;
        }
        .ws-diff-drawer-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            font-size: 11.5px;
            font-weight: 600;
            color: var(--ws-text);
        }
        .ws-diff-drawer-body {
            max-height: 150px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 6px;
            font-size: 12px;
            line-height: 1.45;
            color: var(--ws-text);
            white-space: pre-wrap;
            word-break: break-word;
        }
        .ws-diff-req-item {
            padding: 5px 8px;
            border-radius: 6px;
            background: var(--ws-panel);
            border: 1px solid var(--ws-border);
        }
        .ws-diff-req-label {
            font-size: 10.5px;
            font-weight: 600;
            color: var(--ws-text2);
            margin-bottom: 2px;
        }
        .ws-diff-refine-preview {
            font-size: 11px;
            color: var(--ws-text2);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .ws-diff-refine-ta {
            width: 100%;
            box-sizing: border-box;
            resize: vertical;
            min-height: 62px;
            max-height: 160px;
            padding: 6px 8px;
            border-radius: 6px;
            border: 1px solid var(--ws-border);
            background: var(--ws-panel);
            color: var(--ws-text);
            font-family: inherit;
            font-size: 12px;
            line-height: 1.45;
            outline: none;
        }
        .ws-diff-refine-ta:focus {
            border-color: var(--SmartThemeQuoteColor, #4f8ef7);
        }
        .ws-diff-refine-btns {
            display: flex;
            align-items: center;
            justify-content: flex-end;
            gap: 6px;
        }
        .ws-diff-review-refine {
            background: rgba(128, 128, 128, 0.12);
            background: color-mix(in srgb, var(--SmartThemeQuoteColor, var(--my-color, #4f8ef7)) 14%, transparent);
            border-color: color-mix(in srgb, var(--SmartThemeQuoteColor, var(--my-color, #4f8ef7)) 42%, transparent);
            color: var(--SmartThemeQuoteColor, var(--ws-text));
            font-weight: 600;
        }
        .ws-diff-review-refine.is-open,
        .ws-diff-review-refine:hover {
            filter: none;
            background: color-mix(in srgb, var(--SmartThemeQuoteColor, var(--my-color, #4f8ef7)) 24%, transparent);
            border-color: var(--SmartThemeQuoteColor, var(--my-color, #4f8ef7));
        }
        .ws-diff-review-apply {
            background: rgba(22, 163, 74, 0.13);
            border-color: rgba(22, 163, 74, 0.38);
            color: #15803d;
            font-weight: 600;
        }
        .ws-diff-review-apply:hover {
            filter: none;
            background: rgba(22, 163, 74, 0.21);
            border-color: rgba(22, 163, 74, 0.56);
        }
        .ws-diff-review-apply-a {
            background: rgba(128, 128, 128, 0.14);
            background: color-mix(in srgb, var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7)))) 15%, transparent);
            border-color: var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7))));
            border-color: color-mix(in srgb, var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7)))) 45%, transparent);
            color: var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7))));
            font-weight: 600;
        }
        .ws-diff-review-apply-a:hover {
            filter: none;
            background: rgba(128, 128, 128, 0.22);
            background: color-mix(in srgb, var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7)))) 24%, transparent);
            border-color: var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7))));
        }
        .ws-diff-review-danger {
            background: rgba(239, 68, 68, 0.13);
            border-color: rgba(239, 68, 68, 0.40);
            color: #dc2626;
            font-weight: 600;
        }
        .ws-diff-review-danger:hover {
            filter: none;
            background: rgba(239, 68, 68, 0.22);
            border-color: rgba(239, 68, 68, 0.58);
        }
        .ws-diff-review-footer.is-exit-prompt {
            margin-top: 4px;
            padding: 9px 10px;
            border-radius: 8px;
            background: rgba(128, 128, 128, 0.08);
            background: color-mix(in srgb, var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7)))) 9%, transparent);
            border: 1px solid color-mix(in srgb, var(--SmartThemeQuoteColor, var(--my-color, var(--rd-accent, var(--gd-accent, #4f8ef7)))) 32%, transparent);
        }
        .ws-diff-review-apply:disabled,
        .ws-diff-review-apply-a:disabled,
        .ws-diff-review-refine:disabled,
        .ws-diff-review-danger:disabled,
        .ws-diff-review-skip:disabled {
            opacity: 0.55;
            cursor: default;
        }
        /* ── /naming 랜덤 이름 생성기 CSS ─────────────────────────────────── */
        .ws-naming-tabs {
            display: flex;
            gap: 6px;
            margin-bottom: 8px;
        }
        .ws-naming-tabs > button {
            flex: 1;
            padding: 6px 10px;
            font-size: 12.5px;
            font-weight: 600;
        }
        .ws-naming-subtabs {
            display: flex;
            justify-content: center;
            flex-wrap: wrap;
            gap: 5px;
            margin-bottom: 12px;
        }
        .ws-naming-subtabs > button {
            padding: 4px 10px;
            font-size: 11.5px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            white-space: nowrap;
        }
        .ws-naming-subtabs.is-kr {
            flex-wrap: nowrap;
            gap: 3px;
        }
        .ws-naming-subtabs.is-kr > button {
            flex: 1 1 auto;
            min-width: 0;
            padding: 4px 4px;
            font-size: 11px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 2.5px;
            white-space: nowrap;
        }
        @media (max-width: 410px) {
            .ws-naming-subtabs.is-kr {
                flex-wrap: wrap;
                gap: 4px;
            }
            .ws-naming-subtabs.is-kr > button {
                flex: 1 1 calc(25% - 4px);
                padding: 4px 6px;
            }
        }
        .ws-naming-sex-f {
            color: #c9627e;
            font-size: 10.5px;
        }
        .ws-naming-sex-m {
            color: #4f79b8;
            font-size: 10.5px;
        }
        .ws-naming-card {
            background: var(--ws-panel2);
            border: 1px solid var(--ws-border);
            border-radius: 10px;
            padding: 18px 14px 14px;
            cursor: pointer;
            transition: border-color 0.14s, background 0.14s;
            user-select: text;
            -webkit-user-select: text;
        }
        .ws-naming-card:hover {
            border-color: #d0d0d0;
            background: var(--ws-panel3);
        }
        .ws-naming-result {
            font-size: 22px;
            font-weight: 700;
            color: var(--ws-text);
            letter-spacing: -0.3px;
            min-height: 30px;
            line-height: 1.3;
        }
        .ws-naming-result.is-popping {
            animation: wsNamingPop 0.14s ease-out;
        }
        @keyframes wsNamingPop {
            0% { transform: scale(0.92); opacity: 0.65; }
            60% { transform: scale(1.05); opacity: 1; }
            100% { transform: scale(1); opacity: 1; }
        }
        .ws-naming-hint {
            margin-top: 6px;
            font-size: 11px;
            color: var(--ws-text2);
            transition: color 0.14s;
        }
        .ws-naming-hint.is-copied {
            color: #15803d;
            font-weight: 600;
        }
        .ws-naming-gen-btn {
            flex: 1;
            padding: 8px 14px;
            font-size: 13.5px;
            font-weight: 700;
        }
        .ws-naming-history {
            margin-top: 12px;
            text-align: left;
        }
        .ws-naming-hist-label {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            font-size: 11px;
            color: var(--ws-text2);
            margin-bottom: 5px;
        }
        .ws-naming-hist-clear {
            display: inline-flex;
            align-items: center;
            gap: 3px;
            padding: 1px 6px;
            border: 1px solid transparent;
            border-radius: 5px;
            background: transparent;
            color: var(--ws-text2);
            font-size: 10.5px;
            font-family: inherit;
            line-height: 1.4;
            cursor: pointer;
            transition: background 0.12s, border-color 0.12s, color 0.12s;
        }
        .ws-naming-hist-clear:hover {
            background: var(--ws-panel2);
            border-color: var(--ws-border);
            color: var(--ws-text);
        }
        .ws-naming-chips {
            display: flex;
            flex-wrap: wrap;
            align-content: flex-start;
            gap: 5px;
        }
        .ws-naming-chip {
            padding: 3px 8px;
            font-size: 11.5px;
            line-height: 1.3;
            border-radius: 999px;
            max-width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .ws-naming-nick-wrap {
            text-align: left;
        }
        .ws-naming-nick-search {
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .ws-naming-nick-input {
            flex: 1;
            min-width: 0;
            padding: 7px 10px;
            font-size: 13px;
        }
        .ws-naming-nick-clear {
            padding: 6px 9px;
            font-size: 11.5px;
            line-height: 1.2;
            color: var(--ws-text2);
        }
        .ws-naming-nick-results {
            margin-top: 10px;
            max-height: 230px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 10px;
        }
        .ws-naming-nick-group-title {
            font-size: 11px;
            font-weight: 600;
            color: var(--ws-text2);
            margin-bottom: 5px;
        }
        .ws-naming-nick-chip {
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }
        .ws-naming-nick-empty {
            padding: 16px 12px;
            text-align: center;
            font-size: 12px;
            color: var(--ws-text2);
            background: var(--ws-panel2);
            border: 1px dashed var(--ws-border);
            border-radius: 10px;
            line-height: 1.5;
        }
        .ws-naming-match-wrap {
            text-align: left;
        }
        .ws-naming-match-toolbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            margin-top: 8px;
            flex-wrap: wrap;
        }
        .ws-naming-match-scopes {
            display: inline-flex;
            gap: 4px;
        }
        .ws-naming-match-scopes > button {
            padding: 3px 8px;
            font-size: 11px;
            border-radius: 999px;
        }
        .ws-naming-match-reroll {
            padding: 3px 8px;
            font-size: 11px;
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }
        .ws-naming-match-reroll:disabled {
            opacity: 0.45;
            cursor: default;
        }
        .ws-naming-match-summary {
            margin-top: 8px;
            padding: 6px 9px;
            border-radius: 7px;
            background: var(--ws-panel2);
            border: 1px solid var(--ws-border);
            font-size: 11px;
            color: var(--ws-text2);
            line-height: 1.4;
        }
        .ws-naming-match-grid {
            margin-top: 8px;
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 6px;
        }
        @media (max-width: 320px) {
            .ws-naming-match-grid {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }
        }
        .ws-naming-match-card {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 2px;
            padding: 8px 6px;
            border-radius: 8px;
            border: 1px solid var(--ws-border);
            background: var(--ws-panel2);
            color: var(--ws-text);
            cursor: pointer;
            font-family: inherit;
            transition: border-color 0.14s, background 0.14s, transform 0.08s;
        }
        .ws-naming-match-card:hover {
            background: var(--ws-panel3);
            border-color: var(--ws-text2);
        }
        .ws-naming-match-card:active {
            transform: translateY(1px);
        }
        .ws-naming-match-name {
            font-size: 14px;
            font-weight: 700;
            letter-spacing: -0.2px;
            line-height: 1.25;
            color: var(--ws-text);
        }
        .ws-naming-match-tag {
            font-size: 10px;
            color: var(--ws-text2);
            line-height: 1.2;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 100%;
        }
        .ws-naming-match-tag.is-copied {
            color: #15803d;
            font-weight: 600;
        }
        .ws-naming-match-samples {
            margin-top: 10px;
        }
        .ws-slashie-desc::-webkit-scrollbar { display: none; }

        /* ── /edit 빠른 답장 버튼 미리보기 & #qr--bar 테마 선택 CSS ──────── */
        .ws-qr-style-row {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 6px;
            margin-top: 2px;
        }
        .ws-qr-opt-btn {
            width: 100%;
            min-width: 0;
            height: 24px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 0 6px;
            margin: 0;
            font-size: 10.5px;
            font-family: inherit;
            line-height: normal;
            box-sizing: border-box;
            cursor: pointer;
            outline: none !important;
            transition: transform 0.08s ease, filter 0.12s ease, box-shadow 0.12s ease;
        }
        .ws-qr-opt-btn i {
            font-size: 10.5px;
            margin: 1.5px;
            pointer-events: none;
        }
        .ws-qr-opt-btn.ws-qr-opt-a {
            position: relative;
            --ws-qr-stitch-theme: var(--ao3-red, var(--oled-red-accent, var(--gd-accent, var(--rd-accent, var(--my-color, var(--SmartThemeUnderlineColor, var(--SmartThemeQuoteColor, var(--SmartThemeBorderColor, #7b8fa8))))))));
            --ws-qr-stitch-base: var(--ao3-panel, var(--oled-card, var(--rd-panel, var(--gd-panel, var(--SmartThemeBlurTintColor, #f2f3f5)))));
            border-radius: 7px;
            background: color-mix(in srgb, var(--ws-qr-stitch-theme) 11%, var(--ws-qr-stitch-base));
            border: 1px solid color-mix(in srgb, var(--ws-qr-stitch-theme) 34%, var(--SmartThemeBorderColor, rgba(128,128,128,0.32)));
            color: var(--rd-ink-soft, var(--SmartThemeBodyColor, var(--ws-text)));
            box-shadow: none;
        }
        .ws-qr-opt-btn.ws-qr-opt-a::before {
            content: "";
            position: absolute;
            inset: 2px;
            border: 1px dashed color-mix(in srgb, var(--ws-qr-stitch-theme) 54%, transparent);
            border-radius: 5px;
            pointer-events: none;
            z-index: 0;
        }
        .ws-qr-opt-btn.ws-qr-opt-a i {
            position: relative;
            z-index: 1;
        }
        .ws-qr-opt-btn.ws-qr-opt-b {
            border-radius: 0;
            background: var(--rd-white, var(--ws-panel-bg, #ffffff));
            border: 1px solid var(--rd-line, var(--ws-border, #e3e5e8));
            color: var(--rd-ink-soft, var(--SmartThemeBodyColor, var(--ws-text)));
            box-shadow: none;
        }
        .ws-qr-opt-btn.ws-qr-opt-c {
            border-radius: 7px;
            background: var(--rd-white, var(--ws-panel2, #f6f7f9));
            border: 1px solid var(--rd-line, var(--ws-border, rgba(130,130,130,0.32)));
            color: var(--rd-ink, var(--SmartThemeBodyColor, var(--ws-text)));
            box-shadow: 0 2px 0 var(--rd-line, var(--ws-border, rgba(0,0,0,0.18)));
        }
        .ws-qr-opt-btn.ws-qr-opt-d {
            border-radius: 8px;
            font-size: 10px;
            border: 1px solid var(--rd-line, var(--SmartThemeBorderColor, var(--ws-border)));
            background-color: transparent;
            background-color: rgb(from var(--my-color) r g b / 0.7);
            color: var(--rd-ink-soft, var(--SmartThemeBodyColor, var(--ws-text)));
            box-shadow: none;
        }
        .ws-qr-opt-btn.ws-qr-opt-e {
            position: relative;
            width: 30px;
            height: 26px;
            justify-self: center;
            padding: 0;
            border: none !important;
            border-radius: 0 !important;
            background: transparent !important;
            box-shadow: none !important;
            overflow: visible;
            color: var(--rd-ink-soft, var(--SmartThemeBodyColor, var(--ws-text)));
        }
        .ws-qr-opt-btn.ws-qr-opt-e::before,
        .ws-qr-opt-btn.ws-qr-opt-e::after {
            content: "";
            position: absolute;
            pointer-events: none;
            z-index: 0;
            -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 30'%3E%3Cpath fill='%23000' d='M16 28.2C16 28.2 2.2 19.6 2.2 10.6 2.2 5.4 6.2 1.8 10.8 1.8c2.7 0 4.5 1.4 5.2 2.9.7-1.5 2.5-2.9 5.2-2.9 4.6 0 8.6 3.6 8.6 8.8 0 9-13.8 17.6-13.8 17.6Z'/%3E%3C/svg%3E") center / 100% 100% no-repeat;
            mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 30'%3E%3Cpath fill='%23000' d='M16 28.2C16 28.2 2.2 19.6 2.2 10.6 2.2 5.4 6.2 1.8 10.8 1.8c2.7 0 4.5 1.4 5.2 2.9.7-1.5 2.5-2.9 5.2-2.9 4.6 0 8.6 3.6 8.6 8.8 0 9-13.8 17.6-13.8 17.6Z'/%3E%3C/svg%3E") center / 100% 100% no-repeat;
        }
        .ws-qr-opt-btn.ws-qr-opt-e::before {
            inset: 0;
            background: color-mix(in srgb, var(--my-color, var(--rd-line, var(--SmartThemeBorderColor, #c49aa8))) 72%, rgba(0, 0, 0, 0.24));
        }
        .ws-qr-opt-btn.ws-qr-opt-e::after {
            inset: 1.4px;
            background: rgb(from var(--my-color, var(--rd-panel, #f2dde4)) r g b / 0.85);
        }
        .ws-qr-opt-btn.ws-qr-opt-e i {
            position: relative;
            z-index: 1;
            font-size: 9.5px;
            margin: 0;
            transform: translateY(-1px);
        }
        .ws-qr-opt-btn.ws-qr-opt-f {
            position: relative;
            width: 26px;
            height: 26px;
            justify-self: center;
            padding: 0;
            border-radius: 50%;
            overflow: hidden;
            color: var(--rd-ink-soft, var(--SmartThemeBodyColor, var(--ws-text)));
            border: 1px solid color-mix(in srgb, var(--my-color, var(--rd-line, var(--SmartThemeBorderColor, #a8b6c8))) 58%, rgba(255, 255, 255, 0.55));
            background:
                radial-gradient(circle at 32% 26%, rgba(255, 255, 255, 0.78) 0%, rgba(255, 255, 255, 0.28) 28%, transparent 56%),
                radial-gradient(circle at 72% 78%, rgba(255, 255, 255, 0.44) 0%, transparent 46%),
                radial-gradient(circle at 50% 45%,
                    rgb(from var(--my-color, var(--rd-panel, #dce6f2)) r g b / 0.28) 0%,
                    rgb(from var(--my-color, var(--rd-panel, #dce6f2)) r g b / 0.54) 72%,
                    rgb(from var(--my-color, var(--rd-panel, #c9d6e6)) r g b / 0.72) 100%);
            box-shadow:
                0 2px 4px rgba(0, 0, 0, 0.14),
                0 0 0 1px rgba(255, 255, 255, 0.28),
                inset 0 2px 3px rgba(255, 255, 255, 0.8),
                inset 0 -3px 5px rgba(0, 0, 0, 0.16),
                inset 0 -1px 2px rgba(255, 255, 255, 0.48);
        }
        .ws-qr-opt-btn.ws-qr-opt-f::before {
            content: "";
            position: absolute;
            top: 3px;
            left: 4.5px;
            width: 8.5px;
            height: 4.5px;
            border-radius: 50%;
            transform: rotate(-28deg);
            background: linear-gradient(180deg, rgba(255, 255, 255, 0.94) 0%, rgba(255, 255, 255, 0.14) 100%);
            pointer-events: none;
            z-index: 2;
            transition: opacity 0.1s ease;
        }
        .ws-qr-opt-btn.ws-qr-opt-f::after {
            content: "";
            position: absolute;
            bottom: 3.5px;
            right: 4.5px;
            width: 3px;
            height: 3px;
            border-radius: 50%;
            background: rgba(255, 255, 255, 0.68);
            pointer-events: none;
            z-index: 2;
        }
        .ws-qr-opt-btn.ws-qr-opt-f i {
            position: relative;
            z-index: 1;
            font-size: 9.5px;
            margin: 0;
            text-shadow: 0 1px 0 rgba(255, 255, 255, 0.45);
        }
        .ws-qr-opt-btn.ws-qr-opt-g {
            position: relative;
            background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath d='M16 2.5C21.5 2.5 24.5 4.8 26.8 7.5C29.1 10.2 29.8 14.5 29.2 18.8C28.6 23.1 25.5 27.6 20.8 29C16.1 30.4 10.5 29.6 6.8 26.4C3.1 23.2 2.2 17.8 3 12.8C3.8 7.8 7.2 4.2 11.4 3C13 2.6 14.5 2.5 16 2.5Z' fill='%23f5dfbe' stroke='%23cfa677' stroke-width='1.5'/%3E%3Cpath d='M15.8 4.4C20.2 4.4 23.2 6.2 25 8.8C26.5 11 27.2 14.5 26.8 17.8C25.5 10.5 19.8 6.5 11.2 7.2C8.8 7.4 6.8 8.8 5.4 10.8C6.8 6.8 11 4.4 15.8 4.4Z' fill='%23fcf1de'/%3E%3Ccircle cx='9.5' cy='9.2' r='1.7' fill='%23996b45'/%3E%3Ccircle cx='21.8' cy='8.8' r='1.5' fill='%23a67851'/%3E%3Ccircle cx='7.5' cy='18.5' r='1.6' fill='%23a67851'/%3E%3Ccircle cx='24.2' cy='18.2' r='1.8' fill='%23996b45'/%3E%3Ccircle cx='14.2' cy='24.8' r='1.6' fill='%23996b45'/%3E%3Ccircle cx='20.8' cy='24.2' r='1.3' fill='%23b5875f'/%3E%3Ccircle cx='16' cy='6.2' r='1.2' fill='%23b5875f'/%3E%3C/svg%3E") center / 100% 100% no-repeat;
            border: none;
            box-shadow: none;
            filter: drop-shadow(0 1.5px 1.5px rgba(95, 62, 28, 0.24));
            overflow: visible;
        }
        .ws-qr-opt-btn.ws-qr-opt-g i {
            position: relative;
            z-index: 1;
            font-size: 9.5px;
            margin: 0;
            color: #6f4c2e;
            text-shadow: 0 1px 0 rgba(255, 250, 242, 0.75);
        }
        .ws-qr-opt-btn:hover {
            filter: brightness(0.97);
        }
        .ws-qr-opt-btn:active,
        .ws-qr-opt-btn.ws-qr-opt-active {
            transform: translateY(1.5px);
            filter: brightness(0.91);
            box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.24), inset 0 0 0 1px rgba(0, 0, 0, 0.12) !important;
        }
        .ws-qr-opt-btn.ws-qr-opt-c:active,
        .ws-qr-opt-btn.ws-qr-opt-c.ws-qr-opt-active {
            transform: translateY(2px);
            box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.22) !important;
        }
        .ws-qr-opt-btn.ws-qr-opt-e:active,
        .ws-qr-opt-btn.ws-qr-opt-e.ws-qr-opt-active {
            transform: translateY(1.5px) scale(0.93);
            filter: brightness(0.88);
            box-shadow: none !important;
        }
        .ws-qr-opt-btn.ws-qr-opt-g:active,
        .ws-qr-opt-btn.ws-qr-opt-g.ws-qr-opt-active {
            transform: translateY(1.5px) scale(0.92);
            filter: brightness(0.94);
            box-shadow: none !important;
        }
        .ws-qr-opt-btn.ws-qr-opt-f:active,
        .ws-qr-opt-btn.ws-qr-opt-f.ws-qr-opt-active {
            transform: translateY(1px) scale(0.9);
            filter: brightness(0.94);
            box-shadow:
                inset 0 2.5px 5px rgba(0, 0, 0, 0.26),
                inset 0 -1px 2px rgba(255, 255, 255, 0.42),
                0 0 0 1px rgba(0, 0, 0, 0.08) !important;
        }
        .ws-qr-opt-btn.ws-qr-opt-f:active::before,
        .ws-qr-opt-btn.ws-qr-opt-f.ws-qr-opt-active::before {
            opacity: 0.42;
        }

        html body:is([data-ws-qr-style="a"], [data-ws-qr-style="b"], [data-ws-qr-style="c"]) #form_sheld #send_form #qr--bar .qr--buttons .qr--button,
        html body:is([data-ws-qr-style="a"], [data-ws-qr-style="b"], [data-ws-qr-style="c"]) #qr--bar .qr--button,
        html body:is([data-ws-qr-style="a"], [data-ws-qr-style="b"], [data-ws-qr-style="c"]) .qr--buttons .qr--button {
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            box-sizing: border-box !important;
            min-height: 24px !important;
            min-width: 28px !important;
            padding: 0 8px !important;
            font-size: 10.5px !important;
            line-height: normal !important;
        }
        html body:is([data-ws-qr-style="a"], [data-ws-qr-style="b"], [data-ws-qr-style="c"]) #form_sheld #send_form #qr--bar .qr--buttons .qr--button .fa-solid,
        html body:is([data-ws-qr-style="a"], [data-ws-qr-style="b"], [data-ws-qr-style="c"]) #qr--bar .qr--button .fa-solid,
        html body:is([data-ws-qr-style="a"], [data-ws-qr-style="b"], [data-ws-qr-style="c"]) .qr--buttons .qr--button .fa-solid {
            margin: 1.5px !important;
        }

        html body[data-ws-qr-style="a"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button,
        html body[data-ws-qr-style="a"] #qr--bar .qr--button,
        html body[data-ws-qr-style="a"] .qr--buttons .qr--button {
            position: relative !important;
            --ws-qr-stitch-theme: var(--ao3-red, var(--oled-red-accent, var(--gd-accent, var(--rd-accent, var(--my-color, var(--SmartThemeUnderlineColor, var(--SmartThemeQuoteColor, var(--SmartThemeBorderColor, #7b8fa8))))))));
            --ws-qr-stitch-base: var(--ao3-panel, var(--oled-card, var(--rd-panel, var(--gd-panel, var(--SmartThemeBlurTintColor, #f2f3f5)))));
            padding: 0 7px !important;
            border-radius: 7px !important;
            background: color-mix(in srgb, var(--ws-qr-stitch-theme) 11%, var(--ws-qr-stitch-base)) !important;
            border: 1px solid color-mix(in srgb, var(--ws-qr-stitch-theme) 34%, var(--SmartThemeBorderColor, rgba(128,128,128,0.32))) !important;
            color: var(--rd-ink-soft, var(--SmartThemeBodyColor, var(--ws-text))) !important;
            box-shadow: none !important;
        }
        html body[data-ws-qr-style="a"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button::before,
        html body[data-ws-qr-style="a"] #qr--bar .qr--button::before,
        html body[data-ws-qr-style="a"] .qr--buttons .qr--button::before {
            content: "" !important;
            position: absolute !important;
            inset: 2px !important;
            border: 1px dashed color-mix(in srgb, var(--ws-qr-stitch-theme) 54%, transparent) !important;
            border-radius: 5px !important;
            pointer-events: none !important;
            z-index: 0 !important;
        }
        html body[data-ws-qr-style="a"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .qr--button-icon,
        html body[data-ws-qr-style="a"] #qr--bar .qr--button .qr--button-icon,
        html body[data-ws-qr-style="a"] .qr--buttons .qr--button .qr--button-icon,
        html body[data-ws-qr-style="a"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .qr--button-label,
        html body[data-ws-qr-style="a"] #qr--bar .qr--button .qr--button-label,
        html body[data-ws-qr-style="a"] .qr--buttons .qr--button .qr--button-label,
        html body[data-ws-qr-style="a"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .fa-solid,
        html body[data-ws-qr-style="a"] #qr--bar .qr--button .fa-solid,
        html body[data-ws-qr-style="a"] .qr--buttons .qr--button .fa-solid {
            position: relative !important;
            z-index: 1 !important;
        }
        html body[data-ws-qr-style="a"] #form_sheld #send_form #qr--bar .qr--buttons > .qr--button:nth-child(5n+1),
        html body[data-ws-qr-style="a"] #qr--bar .qr--buttons > .qr--button:nth-child(5n+1),
        html body[data-ws-qr-style="a"] .qr--buttons > .qr--button:nth-child(5n+1) {
            background: color-mix(in srgb, var(--ws-qr-stitch-theme) 22%, var(--ws-qr-stitch-base)) !important;
            border-color: color-mix(in srgb, var(--ws-qr-stitch-theme) 47%, var(--SmartThemeBorderColor, rgba(128,128,128,0.34))) !important;
        }
        html body[data-ws-qr-style="a"] #form_sheld #send_form #qr--bar .qr--buttons > .qr--button:nth-child(5n+1)::before,
        html body[data-ws-qr-style="a"] #qr--bar .qr--buttons > .qr--button:nth-child(5n+1)::before,
        html body[data-ws-qr-style="a"] .qr--buttons > .qr--button:nth-child(5n+1)::before {
            border-color: color-mix(in srgb, var(--ws-qr-stitch-theme) 70%, transparent) !important;
        }
        html body[data-ws-qr-style="a"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:hover,
        html body[data-ws-qr-style="a"] #qr--bar .qr--button:hover,
        html body[data-ws-qr-style="a"] .qr--buttons .qr--button:hover {
            filter: brightness(0.96) !important;
        }
        html body[data-ws-qr-style="a"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:active,
        html body[data-ws-qr-style="a"] #qr--bar .qr--button:active,
        html body[data-ws-qr-style="a"] .qr--buttons .qr--button:active {
            transform: translateY(1px) !important;
            filter: brightness(0.92) !important;
        }
        html body[data-ws-qr-style="b"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button,
        html body[data-ws-qr-style="b"] #qr--bar .qr--button,
        html body[data-ws-qr-style="b"] .qr--buttons .qr--button {
            border-radius: 0 !important;
            background: var(--rd-white, var(--ws-panel-bg, #ffffff)) !important;
            border: 1px solid var(--rd-line, var(--ws-border, #e3e5e8)) !important;
            color: var(--rd-ink-soft, var(--SmartThemeBodyColor, var(--ws-text))) !important;
            box-shadow: none !important;
        }
        html body[data-ws-qr-style="b"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:hover,
        html body[data-ws-qr-style="b"] #qr--bar .qr--button:hover,
        html body[data-ws-qr-style="b"] .qr--buttons .qr--button:hover {
            background: var(--rd-panel, var(--ws-panel2, #f2f3f5)) !important;
            color: var(--rd-ink, var(--ws-text)) !important;
        }
        html body[data-ws-qr-style="c"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button,
        html body[data-ws-qr-style="c"] #qr--bar .qr--button,
        html body[data-ws-qr-style="c"] .qr--buttons .qr--button {
            border-radius: 7px !important;
            background: var(--rd-white, var(--ws-panel2, #f6f7f9)) !important;
            border: 1px solid var(--rd-line, var(--ws-border, rgba(130,130,130,0.32))) !important;
            color: var(--rd-ink, var(--SmartThemeBodyColor, var(--ws-text))) !important;
            box-shadow: 0 2px 0 var(--rd-line, var(--ws-border, rgba(0,0,0,0.18))) !important;
        }
        html body[data-ws-qr-style="c"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:active,
        html body[data-ws-qr-style="c"] #qr--bar .qr--button:active,
        html body[data-ws-qr-style="c"] .qr--buttons .qr--button:active {
            transform: translateY(1px) !important;
            box-shadow: 0 1px 0 var(--rd-line, var(--ws-border, rgba(0,0,0,0.18))) !important;
        }
        html body[data-ws-qr-style="d"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .fa-solid,
        html body[data-ws-qr-style="d"] #qr--bar .qr--button .fa-solid,
        html body[data-ws-qr-style="d"] .qr--buttons .qr--button .fa-solid {
            margin: 1.5px !important;
        }
        html body[data-ws-qr-style="d"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button,
        html body[data-ws-qr-style="d"] #qr--bar .qr--button,
        html body[data-ws-qr-style="d"] .qr--buttons .qr--button {
            font-size: 10px !important;
            min-width: 28px !important;
            border-radius: 8px !important;
            background-color: rgb(from var(--my-color) r g b / 0.7) !important;
        }
        html body[data-ws-qr-style="e"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button,
        html body[data-ws-qr-style="e"] #qr--bar .qr--button,
        html body[data-ws-qr-style="e"] .qr--buttons .qr--button {
            position: relative !important;
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            box-sizing: border-box !important;
            width: 30px !important;
            min-width: 30px !important;
            height: 28px !important;
            min-height: 28px !important;
            padding: 0 !important;
            background: transparent !important;
            background-image: none !important;
            backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            overflow: visible !important;
            color: var(--rd-ink-soft, var(--SmartThemeBodyColor, var(--ws-text))) !important;
            transition: transform 0.08s ease, filter 0.12s ease !important;
        }
        html body[data-ws-qr-style="e"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button::before,
        html body[data-ws-qr-style="e"] #qr--bar .qr--button::before,
        html body[data-ws-qr-style="e"] .qr--buttons .qr--button::before,
        html body[data-ws-qr-style="e"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button::after,
        html body[data-ws-qr-style="e"] #qr--bar .qr--button::after,
        html body[data-ws-qr-style="e"] .qr--buttons .qr--button::after {
            content: "" !important;
            position: absolute !important;
            z-index: 0 !important;
            pointer-events: none !important;
            -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 30'%3E%3Cpath fill='%23000' d='M16 28.2C16 28.2 2.2 19.6 2.2 10.6 2.2 5.4 6.2 1.8 10.8 1.8c2.7 0 4.5 1.4 5.2 2.9.7-1.5 2.5-2.9 5.2-2.9 4.6 0 8.6 3.6 8.6 8.8 0 9-13.8 17.6-13.8 17.6Z'/%3E%3C/svg%3E") center / 100% 100% no-repeat;
            mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 30'%3E%3Cpath fill='%23000' d='M16 28.2C16 28.2 2.2 19.6 2.2 10.6 2.2 5.4 6.2 1.8 10.8 1.8c2.7 0 4.5 1.4 5.2 2.9.7-1.5 2.5-2.9 5.2-2.9 4.6 0 8.6 3.6 8.6 8.8 0 9-13.8 17.6-13.8 17.6Z'/%3E%3C/svg%3E") center / 100% 100% no-repeat;
        }
        html body[data-ws-qr-style="e"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button::before,
        html body[data-ws-qr-style="e"] #qr--bar .qr--button::before,
        html body[data-ws-qr-style="e"] .qr--buttons .qr--button::before {
            inset: 0 !important;
            background: color-mix(in srgb, var(--my-color, var(--rd-line, var(--SmartThemeBorderColor, #c49aa8))) 72%, rgba(0, 0, 0, 0.24)) !important;
        }
        html body[data-ws-qr-style="e"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button::after,
        html body[data-ws-qr-style="e"] #qr--bar .qr--button::after,
        html body[data-ws-qr-style="e"] .qr--buttons .qr--button::after {
            inset: 1.5px !important;
            background: rgb(from var(--my-color, var(--rd-panel, #f2dde4)) r g b / 0.85) !important;
        }
        html body[data-ws-qr-style="e"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .qr--button-icon,
        html body[data-ws-qr-style="e"] #qr--bar .qr--button .qr--button-icon,
        html body[data-ws-qr-style="e"] .qr--buttons .qr--button .qr--button-icon,
        html body[data-ws-qr-style="e"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .qr--button-label,
        html body[data-ws-qr-style="e"] #qr--bar .qr--button .qr--button-label,
        html body[data-ws-qr-style="e"] .qr--buttons .qr--button .qr--button-label,
        html body[data-ws-qr-style="e"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .fa-solid,
        html body[data-ws-qr-style="e"] #qr--bar .qr--button .fa-solid,
        html body[data-ws-qr-style="e"] .qr--buttons .qr--button .fa-solid {
            position: relative !important;
            z-index: 1 !important;
            font-size: 10px !important;
            margin: 0 !important;
            transform: translateY(-1.2px);
        }
        html body[data-ws-qr-style="e"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:hover,
        html body[data-ws-qr-style="e"] #qr--bar .qr--button:hover,
        html body[data-ws-qr-style="e"] .qr--buttons .qr--button:hover {
            filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.16)) brightness(0.96) !important;
        }
        html body[data-ws-qr-style="e"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:active,
        html body[data-ws-qr-style="e"] #qr--bar .qr--button:active,
        html body[data-ws-qr-style="e"] .qr--buttons .qr--button:active {
            transform: translateY(1.5px) scale(0.93) !important;
            filter: brightness(0.9) !important;
        }
        html body[data-ws-qr-style="e"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:has(.qr--button-label:not(.qr--hidden)),
        html body[data-ws-qr-style="e"] #qr--bar .qr--button:has(.qr--button-label:not(.qr--hidden)),
        html body[data-ws-qr-style="e"] .qr--buttons .qr--button:has(.qr--button-label:not(.qr--hidden)) {
            width: auto !important;
            min-width: 36px !important;
            padding: 0 10px !important;
        }
        html body[data-ws-qr-style="f"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button,
        html body[data-ws-qr-style="f"] #qr--bar .qr--button,
        html body[data-ws-qr-style="f"] .qr--buttons .qr--button {
            position: relative !important;
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            box-sizing: border-box !important;
            width: 28px !important;
            min-width: 28px !important;
            height: 28px !important;
            min-height: 28px !important;
            padding: 0 !important;
            border-radius: 999px !important;
            overflow: hidden !important;
            backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
            color: var(--rd-ink-soft, var(--SmartThemeBodyColor, var(--ws-text))) !important;
            border: 1px solid color-mix(in srgb, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.4)) 38%, rgba(255, 255, 255, 0.34)) !important;
            background:
                radial-gradient(circle at 30% 24%, rgba(255, 255, 255, 0.56) 0%, rgba(255, 255, 255, 0.16) 28%, transparent 56%),
                radial-gradient(circle at 72% 78%, rgba(255, 255, 255, 0.24) 0%, transparent 48%),
                radial-gradient(circle at 46% 42%,
                    color-mix(in srgb, var(--SmartThemeBlurTintColor, transparent) 24%, rgba(255, 255, 255, 0.14)) 0%,
                    color-mix(in srgb, var(--SmartThemeBlurTintColor, transparent) 38%, transparent) 66%,
                    color-mix(in srgb, var(--SmartThemeBodyColor, rgba(0, 0, 0, 0.25)) 14%, transparent) 100%) !important;
            box-shadow:
                0 1.5px 4px rgba(0, 0, 0, 0.10),
                inset 0 2px 3px rgba(255, 255, 255, 0.52),
                inset 0 -2.5px 4.5px rgba(0, 0, 0, 0.10),
                inset 0 -1px 2px rgba(255, 255, 255, 0.28) !important;
            transition: transform 0.08s ease, filter 0.12s ease, box-shadow 0.12s ease !important;
        }
        html body[data-ws-qr-style="f"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button::before,
        html body[data-ws-qr-style="f"] #qr--bar .qr--button::before,
        html body[data-ws-qr-style="f"] .qr--buttons .qr--button::before {
            content: "" !important;
            position: absolute !important;
            top: 3px !important;
            left: 5px !important;
            width: 9.5px !important;
            height: 4.5px !important;
            border-radius: 50% !important;
            transform: rotate(-28deg) !important;
            background: linear-gradient(180deg, rgba(255, 255, 255, 0.96) 0%, rgba(255, 255, 255, 0.16) 100%) !important;
            pointer-events: none !important;
            z-index: 2 !important;
            transition: opacity 0.1s ease !important;
        }
        html body[data-ws-qr-style="f"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button::after,
        html body[data-ws-qr-style="f"] #qr--bar .qr--button::after,
        html body[data-ws-qr-style="f"] .qr--buttons .qr--button::after {
            content: "" !important;
            position: absolute !important;
            bottom: 4px !important;
            right: 5px !important;
            width: 4px !important;
            height: 4px !important;
            border-radius: 50% !important;
            background: rgba(255, 255, 255, 0.72) !important;
            pointer-events: none !important;
            z-index: 2 !important;
        }
        html body[data-ws-qr-style="f"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .qr--button-icon,
        html body[data-ws-qr-style="f"] #qr--bar .qr--button .qr--button-icon,
        html body[data-ws-qr-style="f"] .qr--buttons .qr--button .qr--button-icon,
        html body[data-ws-qr-style="f"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .qr--button-label,
        html body[data-ws-qr-style="f"] #qr--bar .qr--button .qr--button-label,
        html body[data-ws-qr-style="f"] .qr--buttons .qr--button .qr--button-label,
        html body[data-ws-qr-style="f"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .fa-solid,
        html body[data-ws-qr-style="f"] #qr--bar .qr--button .fa-solid,
        html body[data-ws-qr-style="f"] .qr--buttons .qr--button .fa-solid {
            position: relative !important;
            z-index: 1 !important;
            font-size: 10px !important;
            margin: 0 !important;
            text-shadow: 0 1px 0 rgba(255, 255, 255, 0.45);
        }
        html body[data-ws-qr-style="f"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:hover,
        html body[data-ws-qr-style="f"] #qr--bar .qr--button:hover,
        html body[data-ws-qr-style="f"] .qr--buttons .qr--button:hover {
            transform: translateY(-0.5px) scale(1.04) !important;
            filter: brightness(1.03) !important;
        }
        html body[data-ws-qr-style="f"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:active,
        html body[data-ws-qr-style="f"] #qr--bar .qr--button:active,
        html body[data-ws-qr-style="f"] .qr--buttons .qr--button:active {
            transform: translateY(1px) scale(0.9) !important;
            filter: brightness(0.94) !important;
            box-shadow:
                inset 0 2.5px 5px rgba(0, 0, 0, 0.26),
                inset 0 -1px 2px rgba(255, 255, 255, 0.42),
                0 0 0 1px rgba(0, 0, 0, 0.08) !important;
        }
        html body[data-ws-qr-style="f"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:active::before,
        html body[data-ws-qr-style="f"] #qr--bar .qr--button:active::before,
        html body[data-ws-qr-style="f"] .qr--buttons .qr--button:active::before {
            opacity: 0.42 !important;
        }
        html body[data-ws-qr-style="f"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:has(.qr--button-label:not(.qr--hidden)),
        html body[data-ws-qr-style="f"] #qr--bar .qr--button:has(.qr--button-label:not(.qr--hidden)),
        html body[data-ws-qr-style="f"] .qr--buttons .qr--button:has(.qr--button-label:not(.qr--hidden)) {
            width: auto !important;
            min-width: 34px !important;
            padding: 0 10px !important;
            border-radius: 999px !important;
        }
        html body[data-ws-qr-style="f"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:has(.qr--button-label:not(.qr--hidden)) .qr--button-icon,
        html body[data-ws-qr-style="f"] #qr--bar .qr--button:has(.qr--button-label:not(.qr--hidden)) .qr--button-icon,
        html body[data-ws-qr-style="f"] .qr--buttons .qr--button:has(.qr--button-label:not(.qr--hidden)) .qr--button-icon {
            margin-right: 4px !important;
        }

        html body[data-ws-qr-style="g"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button,
        html body[data-ws-qr-style="g"] #qr--bar .qr--button,
        html body[data-ws-qr-style="g"] .qr--buttons .qr--button {
            position: relative !important;
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            box-sizing: border-box !important;
            width: 30px !important;
            min-width: 30px !important;
            height: 28px !important;
            min-height: 28px !important;
            padding: 0 !important;
            background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 36 34'%3E%3Cdefs%3E%3ClinearGradient id='cb' x1='0%25' y1='0%25' x2='0%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='%23FBD896'/%3E%3Cstop offset='55%25' stop-color='%23EAB264'/%3E%3Cstop offset='100%25' stop-color='%23D69244'/%3E%3C/linearGradient%3E%3C/defs%3E%3Cpath d='M18 3C24 2.8 29.2 5.7 31.6 10.6C33.8 15 33.4 20.6 30.2 25.1C27.2 29.3 22.2 31.5 16.9 31.2C11.1 30.9 5.9 27.9 3.8 22.8C1.7 17.8 2.9 11.7 6.8 7.5C9.8 4.4 13.7 3.1 18 3Z' fill='url(%23cb)' stroke='%234E2A14' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'/%3E%3Cpath d='M7.2 21.5C9.4 26.8 15.2 29.5 21.2 28.8C24.8 28.4 27.6 26.8 29.4 24.4C26.5 29 20.9 30.8 15.4 30.2C10.8 29.6 7 26.4 5.4 22.1Z' fill='%23B8732F' opacity='0.34'/%3E%3Cpath d='M9.2 10.2C11.2 7.5 14.3 6.2 17.6 5.9' fill='none' stroke='%23FFF0CE' stroke-width='2' stroke-linecap='round' opacity='0.82'/%3E%3Ccircle cx='11.2' cy='11.8' r='2.3' fill='%235C2B11' stroke='%234E2A14' stroke-width='0.9'/%3E%3Ccircle cx='10.5' cy='11.1' r='0.55' fill='%23A87654' opacity='0.8'/%3E%3Ccircle cx='23.5' cy='10.4' r='2.1' fill='%236B3618' stroke='%234E2A14' stroke-width='0.9'/%3E%3Ccircle cx='22.9' cy='9.8' r='0.5' fill='%23B3815E' opacity='0.8'/%3E%3Ccircle cx='9.6' cy='21.5' r='2.0' fill='%236B3618' stroke='%234E2A14' stroke-width='0.9'/%3E%3Ccircle cx='25.8' cy='19.8' r='2.4' fill='%235C2B11' stroke='%234E2A14' stroke-width='0.9'/%3E%3Ccircle cx='25.1' cy='19.1' r='0.55' fill='%23A87654' opacity='0.8'/%3E%3Ccircle cx='16.8' cy='25.2' r='2.2' fill='%235C2B11' stroke='%234E2A14' stroke-width='0.9'/%3E%3Ccircle cx='18.1' cy='15.6' r='1.7' fill='%237A3E1D'/%3E%3C/svg%3E") center / 100% 100% no-repeat !important;
            backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            filter: drop-shadow(0 1.5px 1.5px rgba(78, 42, 20, 0.28)) !important;
            overflow: visible !important;
            color: #4e2a14 !important;
            transition: transform 0.08s ease, filter 0.12s ease !important;
        }
        html body[data-ws-qr-style="g"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:nth-child(6n+4),
        html body[data-ws-qr-style="g"] #qr--bar .qr--button:nth-child(6n+4),
        html body[data-ws-qr-style="g"] .qr--buttons .qr--button:nth-child(6n+4) {
            background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 36 34'%3E%3Cdefs%3E%3ClinearGradient id='cm' x1='0%25' y1='0%25' x2='0%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='%23FBD896'/%3E%3Cstop offset='55%25' stop-color='%23EAB264'/%3E%3Cstop offset='100%25' stop-color='%23D69244'/%3E%3C/linearGradient%3E%3C/defs%3E%3Cpath d='M18 3C24 2.8 29.2 5.7 31.6 10.6C33.8 15 33.4 20.6 30.2 25.1C27.2 29.3 22.2 31.5 16.9 31.2C11.1 30.9 5.9 27.9 3.8 22.8C1.7 17.8 2.9 11.7 6.8 7.5C9.8 4.4 13.7 3.1 18 3Z' fill='url(%23cm)' stroke='%234E2A14' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'/%3E%3Cpath d='M7.2 21.5C9.4 26.8 15.2 29.5 21.2 28.8C24.8 28.4 27.6 26.8 29.4 24.4C26.5 29 20.9 30.8 15.4 30.2C10.8 29.6 7 26.4 5.4 22.1Z' fill='%23B8732F' opacity='0.34'/%3E%3Cpath d='M9.2 10.2C11.2 7.5 14.3 6.2 17.6 5.9' fill='none' stroke='%23FFF0CE' stroke-width='2' stroke-linecap='round' opacity='0.82'/%3E%3Ccircle cx='11.2' cy='11.8' r='2.8' fill='%23E8453C' stroke='%234E2A14' stroke-width='1.1'/%3E%3Ccircle cx='10.3' cy='10.9' r='0.7' fill='%23FFFFFF' opacity='0.85'/%3E%3Ccircle cx='23.5' cy='10.3' r='2.7' fill='%23FFD02C' stroke='%234E2A14' stroke-width='1.1'/%3E%3Ccircle cx='22.6' cy='9.5' r='0.65' fill='%23FFFFFF' opacity='0.9'/%3E%3Ccircle cx='9.8' cy='21.6' r='2.7' fill='%233B82F6' stroke='%234E2A14' stroke-width='1.1'/%3E%3Ccircle cx='8.9' cy='20.7' r='0.65' fill='%23FFFFFF' opacity='0.85'/%3E%3Ccircle cx='25.6' cy='20.4' r='2.8' fill='%234ADE80' stroke='%234E2A14' stroke-width='1.1'/%3E%3Ccircle cx='24.7' cy='19.5' r='0.65' fill='%23FFFFFF' opacity='0.85'/%3E%3Ccircle cx='16.9' cy='25.3' r='2.5' fill='%23FB923C' stroke='%234E2A14' stroke-width='1.1'/%3E%3Ccircle cx='16.1' cy='24.5' r='0.6' fill='%23FFFFFF' opacity='0.85'/%3E%3C/svg%3E") center / 100% 100% no-repeat !important;
        }
        html body[data-ws-qr-style="g"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .qr--button-icon,
        html body[data-ws-qr-style="g"] #qr--bar .qr--button .qr--button-icon,
        html body[data-ws-qr-style="g"] .qr--buttons .qr--button .qr--button-icon,
        html body[data-ws-qr-style="g"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .qr--button-label,
        html body[data-ws-qr-style="g"] #qr--bar .qr--button .qr--button-label,
        html body[data-ws-qr-style="g"] .qr--buttons .qr--button .qr--button-label,
        html body[data-ws-qr-style="g"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button .fa-solid,
        html body[data-ws-qr-style="g"] #qr--bar .qr--button .fa-solid,
        html body[data-ws-qr-style="g"] .qr--buttons .qr--button .fa-solid {
            position: relative !important;
            z-index: 1 !important;
            font-size: 10px !important;
            margin: 0 !important;
            color: #6f4c2e !important;
            text-shadow: 0 1px 0 rgba(255, 250, 242, 0.75);
        }
        html body[data-ws-qr-style="g"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:hover,
        html body[data-ws-qr-style="g"] #qr--bar .qr--button:hover,
        html body[data-ws-qr-style="g"] .qr--buttons .qr--button:hover {
            transform: translateY(-0.5px) scale(1.04) !important;
            filter: drop-shadow(0 2px 2px rgba(95, 62, 28, 0.28)) brightness(1.02) !important;
        }
        html body[data-ws-qr-style="g"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:active,
        html body[data-ws-qr-style="g"] #qr--bar .qr--button:active,
        html body[data-ws-qr-style="g"] .qr--buttons .qr--button:active {
            transform: translateY(1.5px) scale(0.92) !important;
            filter: drop-shadow(0 0.5px 0.5px rgba(95, 62, 28, 0.25)) brightness(0.95) !important;
        }
        html body[data-ws-qr-style="g"] #form_sheld #send_form #qr--bar .qr--buttons .qr--button:has(.qr--button-label:not(.qr--hidden)),
        html body[data-ws-qr-style="g"] #qr--bar .qr--button:has(.qr--button-label:not(.qr--hidden)),
        html body[data-ws-qr-style="g"] .qr--buttons .qr--button:has(.qr--button-label:not(.qr--hidden)) {
            width: auto !important;
            min-width: 36px !important;
            padding: 0 10px !important;
        }

        /* 채팅 이미지 선명도 보정 (ST 코어 -webkit-optimize-contrast / flex 스트레치 보정) */
        .mes .mes_img_container {
            align-items: center;
            transition: none !important;
        }
        .mes .mes_img_container .mes_img,
        img.mes_img {
            image-rendering: auto !important;
            width: auto;
            height: auto;
            max-width: 100%;
            object-fit: contain;
            transform: none;
            will-change: auto;
        }
    `;
    document.head.appendChild(s);
}

(() => {
    injectThemeCSS();
    applyWsHlColor();
    applyWsHlCurColor();
    applyWsQrBtnStyle();
    initMoveSnapshotClearing();

    registerBasicCommands();
    registerFindsChangeCommands();
    registerHiddenSwipedCommands();
    registerConvertCommand();
    registerEditModeCommand();
    registerDellCommand();
    registerFempovQuickAuCommands();
    registerFontCommands();
    registerDifferenceCommands();
    registerNamingCommands();
    registerRestoreCommand();
    initGlobalSlashAutoComplete();

    initDragTools();
    initEnhancedDelete();
    initTextboxSearch();
    initSticky();
    initStickypad();
    initHideAlarmWatcher();
    initRestoreWatcher();
    initUiGuards();
    initQrSubmenuPortal();
})();

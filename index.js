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
import { applyWsHlColor, applyWsHlCurColor, applyWsQrBtnStyle, initMoveSnapshotClearing } from './core/state.js';
import { registerBasicCommands } from './features/commands-basic.js';
import { registerFindsChangeCommands } from './features/finds-change.js';
import { initDragTools } from './features/drag-tools.js';
import { registerDellCommand, initEnhancedDelete } from './features/enhanced-delete.js';
import { initTextboxSearch } from './features/textbox-search.js';
import { initSticky, initStickypad } from './features/sticky.js';
import { registerHiddenSwipedCommands, initHideAlarmWatcher } from './features/hidden-swiped.js';
import { registerConvertCommand } from './features/convert.js';
import { registerEditModeCommand } from './features/edit-settings.js';
import { registerFempovQuickAuCommands } from './features/fempov-quickau.js';
import { registerFontCommands } from './features/font-tools.js';
import { registerDifferenceCommands } from './features/difference.js';
import { registerNamingCommands } from './features/naming.js';
import { registerRestoreCommand, initRestoreWatcher } from './features/restore.js';
import { initUiGuards } from './guards/ui-guards.js';
import { initQrSubmenuPortal } from './guards/qr-submenu-portal.js';

(() => {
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

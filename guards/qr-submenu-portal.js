// ─────────────────────────────────────────────────────────────────────────
// Quick Reply Context Menu & Submenu Portal
// - Appends nested .ctx-sub-menu popups directly to .ctx-blocker so scrolling
//   parent menus never clip submenus.
// - Keeps already-open submenus stationary while parent menus scroll.
// - Injects default popup styling & single-line ellipsis truncation even when
//   custom CSS snippets are disabled, exposing size variables without hardcoding.
// ─────────────────────────────────────────────────────────────────────────

const PATCH_FLAG = '__wsQrSubmenuPortalInstalled';
const STYLE_ID = 'ws-qr-portal-css';
const VIEWPORT_PAD = 8;
const SUBMENU_GAP = 4;
const HOVER_HIDE_DELAY_MS = 180;
const TOUCH_SYNTHETIC_WINDOW_MS = 750;

let lastTouchTs = 0;

function injectQrPortalCSS() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
        /* 화면 대비 크기만 저명시도(:where) + CSS 변수로 두어 외부 CSS로 쉽게 덮어쓸 수 있음 */
        :where(:root) {
            --ws-qr-menu-min-width: 165px;
            --ws-qr-menu-max-width: clamp(180px, 46vw, 250px);
            --ws-qr-menu-max-height: 33vh;
        }

        /* 그룹화(.qr--hasCtx) QR 버튼도 일반 버튼과 동일한 크기·모양으로 통일 (파이프·⋮ 제거, 버튼 전체 클릭 시 메뉴 오픈) */
        #qr--bar .qr--button.qr--hasCtx,
        #qr--popout > .qr--body > .qr--buttons .qr--button.qr--hasCtx {
            position: relative;
        }

        #qr--bar .qr--button.qr--hasCtx > .qr--button-expander,
        #qr--popout > .qr--body > .qr--buttons .qr--button.qr--hasCtx > .qr--button-expander,
        .qr--buttons .qr--button.qr--hasCtx > .qr--button-expander {
            position: absolute;
            inset: 0;
            display: block;
            width: 100%;
            height: 100%;
            margin: 0;
            padding: 0;
            border: none;
            border-left: none;
            border-radius: inherit;
            background: transparent;
            color: transparent;
            font-size: 0;
            line-height: 0;
            overflow: hidden;
            z-index: 2;
            touch-action: manipulation;
        }

        div.ctx-blocker {
            z-index: 9999;
            touch-action: manipulation;
        }

        :where(ul.list-group.ctx-menu, .ctx-menu) {
            width: max-content;
            min-width: var(--ws-qr-menu-min-width);
            max-width: var(--ws-qr-menu-max-width);
            max-height: var(--ws-qr-menu-max-height);
        }

        ul.list-group.ctx-menu {
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            flex-wrap: nowrap;
            color: var(--gd-text, var(--SmartThemeBodyColor));
            background: var(--gd-panel, var(--SmartThemeBlurTintColor));
            border: 1px solid var(--gd-border, var(--SmartThemeBorderColor));
            border-radius: 12px;
            box-shadow: 0 6px 20px #0002;
            backdrop-filter: none;
            -webkit-backdrop-filter: none;
            text-shadow: none;
            padding: 4px;
            margin: 0;
            list-style: none;
            font-family: var(--mainFontFamily, Arial, "Helvetica Neue", sans-serif);
            font-size: var(--mainFontSize);
            line-height: 1.35;
            overflow-y: auto;
            overflow-x: hidden;
            scrollbar-width: thin;
            touch-action: manipulation;
        }

        ul.list-group.ctx-menu:not(.ctx-sub-menu) {
            transform: translate(-50%, -1.5%);
        }

        ul.list-group.ctx-menu.ctx-sub-menu {
            margin: 0;
            transform: none;
        }

        body ul.list-group.ctx-menu > .list-group-item.ctx-item {
            box-sizing: border-box;
            display: flex;
            flex: 0 0 auto;
            align-items: center;
            column-gap: 10px;
            width: 100%;
            max-width: 100%;
            min-width: 0;
            padding: 6px 10px;
            margin: 0;
            border: none;
            border-radius: 8px;
            background: transparent;
            color: var(--gd-text, var(--SmartThemeBodyColor));
            font-size: 1em;
            line-height: 1.35;
            white-space: nowrap;
            overflow: hidden;
            opacity: 1;
            touch-action: manipulation;
            transition: none;
        }

        body ul.list-group.ctx-menu > .list-group-item.ctx-item > :is(.qr--button-icon, .qr--button-label, .ctx-expander) {
            opacity: 0.5;
            transition: none;
        }

        body ul.list-group.ctx-menu > .list-group-item.ctx-item:hover,
        body ul.list-group.ctx-menu > .list-group-item.ctx-item:active {
            background: transparent;
        }

        body ul.list-group.ctx-menu > .list-group-item.ctx-item:hover > :is(.qr--button-icon, .qr--button-label, .ctx-expander),
        body ul.list-group.ctx-menu > .list-group-item.ctx-item:active > :is(.qr--button-icon, .qr--button-label, .ctx-expander) {
            opacity: 1;
        }

        body ul.list-group.ctx-menu > .list-group-item.ctx-item > .qr--button-icon:not(.qr--hidden) {
            width: 20px;
            height: 20px;
            margin: 0;
            font-size: 1em;
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }

        body ul.list-group.ctx-menu > .list-group-item.ctx-item > .qr--button-label:not(.qr--hidden) {
            flex: 1 1 auto;
            min-width: 0;
            text-align: left;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        body ul.list-group.ctx-menu > .list-group-item.ctx-item > .ctx-expander {
            flex: 0 0 auto;
            border-left: none;
            margin-left: auto;
            margin-right: -4px;
            padding: 4px 8px;
            width: auto;
            min-width: 1.4em;
            text-align: center;
            touch-action: manipulation;
        }

        body ul.list-group.ctx-menu > .list-group-item.ctx-header {
            box-sizing: border-box;
            flex: 0 0 auto;
            max-width: 100%;
            padding: 5px 10px 3px;
            margin: 0;
            border: none;
            border-radius: 0;
            background: transparent;
            font-size: 0.85em;
            font-weight: 700;
            line-height: 1.3;
            color: var(--gd-muted, var(--SmartThemeEmColor));
            opacity: 0.85;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            cursor: default;
        }

        body ul.list-group.ctx-menu > .ctx-item + .ctx-header {
            border-top: 1px solid var(--gd-divider, var(--SmartThemeBorderColor));
            margin-top: 4px;
            padding-top: 7px;
        }
    `;
    document.head.appendChild(style);
}

function recordTouchActivity(evt) {
    if (evt.type === 'touchstart' || evt.pointerType === 'touch' || evt.pointerType === 'pen') {
        lastTouchTs = Date.now();
    }
}

function isRecentTouch() {
    return (Date.now() - lastTouchTs) < TOUCH_SYNTHETIC_WINDOW_MS;
}

function cancelSubHide(sub) {
    if (sub._portalHideTimer) {
        clearTimeout(sub._portalHideTimer);
        sub._portalHideTimer = null;
    }
}

function cancelSubHideChain(sub) {
    cancelSubHide(sub);
    const owner = sub.parentMenu?._subMenuInstance;
    if (owner) cancelSubHideChain(owner);
}

function scheduleSubHide(sub, delay = HOVER_HIDE_DELAY_MS) {
    cancelSubHide(sub);
    sub._portalHideTimer = setTimeout(() => {
        sub._portalHideTimer = null;
        forceHideSubMenu(sub);
    }, delay);
}

function scheduleSubHideChain(sub, delay = HOVER_HIDE_DELAY_MS) {
    scheduleSubHide(sub, delay);
    const owner = sub.parentMenu?._subMenuInstance;
    if (owner) scheduleSubHideChain(owner, delay);
}

function forceHideSubMenu(sub) {
    sub._portalExplicitCollapse = true;
    try {
        sub.hide();
    } finally {
        sub._portalExplicitCollapse = false;
    }
}

function clampContextMenu(ctx) {
    if (!ctx.isActive || !ctx.menu?.isConnected || !ctx.root?.isConnected) return;
    const blockerRect = ctx.root.getBoundingClientRect();
    // Guard against collapsed/unlaid blockers so the menu is never pushed off-edge
    if (blockerRect.width < 50 || blockerRect.height < 50) return;

    const rect = ctx.menu.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let dx = 0;
    let dy = 0;

    if (rect.left < VIEWPORT_PAD) dx = VIEWPORT_PAD - rect.left;
    else if (rect.right > vw - VIEWPORT_PAD) dx = (vw - VIEWPORT_PAD) - rect.right;

    if (rect.top < VIEWPORT_PAD) dy = VIEWPORT_PAD - rect.top;
    else if (rect.bottom > vh - VIEWPORT_PAD) dy = (vh - VIEWPORT_PAD) - rect.bottom;

    if (dx !== 0) {
        const curLeft = parseFloat(ctx.menu.style.left) || 0;
        ctx.menu.style.left = `${Math.round(curLeft + dx)}px`;
    }
    if (dy !== 0) {
        const curBottom = parseFloat(ctx.menu.style.bottom) || 0;
        ctx.menu.style.bottom = `${Math.round(curBottom - dy)}px`;
    }
}

function positionSubMenu(sub) {
    if (!sub.isActive || !sub.root?.isConnected || !sub.parentEl) return;

    const blocker = sub.parentEl.closest('.ctx-blocker');
    const blockerRect = blocker ? blocker.getBoundingClientRect() : null;
    const useAbsoluteInBlocker = Boolean(blockerRect && blockerRect.width >= 50 && blockerRect.height >= 50);

    sub.root.style.position = useAbsoluteInBlocker ? 'absolute' : 'fixed';
    sub.root.style.margin = '0';
    sub.root.style.transform = 'none';
    sub.root.style.right = 'auto';
    sub.root.style.bottom = 'auto';
    sub.root.style.zIndex = '2147483000';

    const itemRect = sub.parentEl.getBoundingClientRect();
    const menuRect = sub.parentMenu ? sub.parentMenu.getBoundingClientRect() : itemRect;
    const subRect = sub.root.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = menuRect.right + SUBMENU_GAP;
    if (left + subRect.width > vw - VIEWPORT_PAD) {
        const flippedLeft = menuRect.left - subRect.width - SUBMENU_GAP;
        left = flippedLeft >= VIEWPORT_PAD
            ? flippedLeft
            : Math.max(VIEWPORT_PAD, vw - subRect.width - VIEWPORT_PAD);
    }

    let top = itemRect.top;
    if (top + subRect.height > vh - VIEWPORT_PAD) {
        top = Math.max(
            VIEWPORT_PAD,
            Math.min(itemRect.bottom - subRect.height, vh - subRect.height - VIEWPORT_PAD),
        );
    }
    if (top < VIEWPORT_PAD) top = VIEWPORT_PAD;

    if (useAbsoluteInBlocker) {
        sub.root.style.left = `${Math.round(left - blockerRect.left)}px`;
        sub.root.style.top = `${Math.round(top - blockerRect.top)}px`;
    } else {
        sub.root.style.left = `${Math.round(left)}px`;
        sub.root.style.top = `${Math.round(top)}px`;
    }
}

function bindSiblingExclusion(sub) {
    for (const item of sub.itemList || []) {
        if (item.childList?.length > 0 && !item.onExpand) {
            item.onExpand = () => {
                sub.itemList.filter(it => it !== item).forEach(it => it.collapse());
            };
        }
    }
}

function applyPrototypes(ContextMenu, MenuItem, SubMenu) {
    if (globalThis[PATCH_FLAG]) return;
    globalThis[PATCH_FLAG] = true;

    document.addEventListener('pointerdown', recordTouchActivity, { capture: true, passive: true });
    document.addEventListener('touchstart', recordTouchActivity, { capture: true, passive: true });
    // Safety belt: if a theme or inner icon intercepts click inside a grouped QR button, forward directly to its expander
    document.addEventListener('click', (evt) => {
        if (evt.ctrlKey) return;
        const btn = evt.target?.closest?.('.qr--button.qr--hasCtx');
        if (!btn) return;
        if (evt.target.closest('.qr--button-expander')) return;
        const expander = btn.querySelector(':scope > .qr--button-expander');
        if (!expander) return;
        evt.stopImmediatePropagation();
        evt.stopPropagation();
        evt.preventDefault();
        expander.dispatchEvent(new MouseEvent('click', {
            bubbles: false,
            cancelable: true,
            clientX: evt.clientX,
            clientY: evt.clientY,
        }));
    }, true);

    const origCtxRender = ContextMenu.prototype.render;
    const origCtxShow = ContextMenu.prototype.show;
    const origCtxHide = ContextMenu.prototype.hide;

    ContextMenu.prototype.render = function () {
        const root = origCtxRender.call(this);
        if (root) root.style.touchAction = 'manipulation';
        if (this.menu && !this.menu.__qrPortalBound) {
            this.menu.__qrPortalBound = true;
            this.menu.style.touchAction = 'manipulation';
            this.menu.addEventListener('click', (evt) => evt.stopPropagation());
        }
        return root;
    };

    ContextMenu.prototype.show = function (evt) {
        const hasCoords = Number.isFinite(evt?.clientX) && Number.isFinite(evt?.clientY) && !(evt.clientX === 0 && evt.clientY === 0);
        const coords = hasCoords
            ? { clientX: evt.clientX, clientY: evt.clientY }
            : { clientX: Math.round(window.innerWidth / 2), clientY: Math.round(window.innerHeight - 60) };
        origCtxShow.call(this, coords);
        clampContextMenu(this);
        requestAnimationFrame(() => clampContextMenu(this));
    };

    ContextMenu.prototype.hide = function () {
        this.itemList?.forEach(it => it.collapse?.());
        return origCtxHide.call(this);
    };

    const origItemRender = MenuItem.prototype.render;

    MenuItem.prototype.render = function () {
        const hasChildren = Array.isArray(this.childList) && this.childList.length > 0;
        const hasAction = Boolean(String(this.value ?? '').trim());
        const savedCallback = this.callback;
        // Container-only folders should not execute an empty command into #send_textarea
        if (hasChildren && !hasAction && savedCallback) {
            this.callback = null;
        }
        let item;
        try {
            item = origItemRender.call(this);
        } finally {
            this.callback = savedCallback;
        }

        if (item && !item.__qrPortalBound) {
            item.__qrPortalBound = true;
            item.__qrMenuItem = this;
            if (hasChildren && !hasAction) {
                item.addEventListener('click', (evt) => {
                    if (evt.target.closest('.ctx-expander')) return;
                    evt.stopPropagation();
                    evt.preventDefault();
                    this.toggle();
                });
            }
        }
        return item;
    };

    MenuItem.prototype.expand = function () {
        if (this.onExpand) this.onExpand();
        if (!this.subMenu) return;
        this.subMenu._portalExplicitExpand = true;
        try {
            this.subMenu.show(this.root);
        } finally {
            this.subMenu._portalExplicitExpand = false;
        }
    };

    MenuItem.prototype.collapse = function () {
        if (this.subMenu) forceHideSubMenu(this.subMenu);
    };

    // Fix upstream SillyTavern inverted toggle() conditional
    MenuItem.prototype.toggle = function () {
        if (this.subMenu?.isActive) {
            this.collapse();
        } else {
            this.expand();
        }
    };

    const origSubRender = SubMenu.prototype.render;

    SubMenu.prototype.render = function () {
        const menu = origSubRender.call(this);
        bindSiblingExclusion(this);
        if (menu) {
            menu._subMenuInstance = this;
            menu.style.touchAction = 'manipulation';
            if (!menu.__qrPortalBound) {
                menu.__qrPortalBound = true;
                menu.addEventListener('click', (evt) => evt.stopPropagation());
                menu.addEventListener('pointerenter', (evt) => {
                    if (evt.pointerType === 'touch') return;
                    cancelSubHideChain(this);
                });
                menu.addEventListener('pointerleave', (evt) => {
                    if (evt.pointerType === 'touch') return;
                    scheduleSubHideChain(this, HOVER_HIDE_DELAY_MS);
                });
            }
        }
        return menu;
    };

    SubMenu.prototype.show = function (parent) {
        const byHover = !this._portalExplicitExpand;
        if (byHover) {
            if (isRecentTouch()) return;
            parent?.__qrMenuItem?.onExpand?.();
        }

        cancelSubHideChain(this);
        // Keep already-open submenus locked at their initial position even if the user scrolls
        if (this.isActive) return;

        this.isActive = true;
        this.parentEl = parent;
        this.parentMenu = parent.closest('.ctx-menu');
        this.render();

        const blocker = parent.closest('.ctx-blocker') || document.body;
        blocker.append(this.root);

        const openScrollTop = this.parentMenu?.scrollTop ?? 0;
        positionSubMenu(this);
        requestAnimationFrame(() => {
            if (this.parentMenu && this.parentMenu.scrollTop !== openScrollTop) return;
            positionSubMenu(this);
        });
    };

    SubMenu.prototype.hide = function () {
        if (!this._portalExplicitCollapse) {
            if (isRecentTouch()) return;
            scheduleSubHideChain(this, HOVER_HIDE_DELAY_MS);
            return;
        }

        cancelSubHide(this);
        this.itemList?.forEach(it => it.collapse?.());
        if (this.root) {
            this.root.remove();
            this.root.style.position = '';
            this.root.style.top = '';
            this.root.style.left = '';
            this.root.style.right = '';
            this.root.style.bottom = '';
            this.root.style.transform = '';
            this.root.style.margin = '';
            this.root.style.zIndex = '';
        }
        this.isActive = false;
    };
}

export async function initQrSubmenuPortal() {
    injectQrPortalCSS();
    try {
        const [{ ContextMenu }, { MenuItem }, { SubMenu }] = await Promise.all([
            import('../../../quick-reply/src/ui/ctx/ContextMenu.js'),
            import('../../../quick-reply/src/ui/ctx/MenuItem.js'),
            import('../../../quick-reply/src/ui/ctx/SubMenu.js'),
        ]);
        applyPrototypes(ContextMenu, MenuItem, SubMenu);
    } catch {
        // Ignore safely if Quick Replies module path is unavailable in this environment
    }
}

// ─────────────────────────────────────────────────────────────────────────
// UI Guards (Character Sheet Edit Guard & Regex UI Guards)
// - Character Sheet Edit Guard: prevents SillyTavern from reloading/re-rendering
//   the chat on every keystroke when editing character fields (description,
//   personality, scenario, notes, etc.) if only the initial greeting message is
//   present and greeting/name itself hasn't changed.
// - Regex Preset Order Guard: prevents RegexPresetManager.applyPresetList() from
//   sorting disabled regex scripts to the top (-1 index) and scrambling order
//   when applying a regex preset (including connection profile switches).
// - Regex Scroll Guard: prevents mobile/extension-drawer scroll jumps at the
//   source via static overflow-anchor suppression, synchronous $.fn.empty() +
//   section min-height locking with scoped reload/#send_textarea focus guard,
//   and HTMLDialogElement showModal/close scroll restore.
// ─────────────────────────────────────────────────────────────────────────

export function initCharSheetGuard() {
    if (window._wsCharGuardCleanup) window._wsCharGuardCleanup();

    let lastGreetingVal = null;
    let lastCharName = null;
    let restoreTimer = null;
    let taintedBackup = null;

    function syncLastValues() {
        const greetingEl = document.getElementById('firstmessage_textarea');
        const nameEl = document.getElementById('character_name_pole');
        if (greetingEl) lastGreetingVal = greetingEl.value;
        if (nameEl) lastCharName = nameEl.value;
    }

    function restoreTaintedIfPending() {
        if (restoreTimer) {
            clearTimeout(restoreTimer);
            restoreTimer = null;
        }
        if (taintedBackup) {
            const { meta, wasTainted } = taintedBackup;
            taintedBackup = null;
            if (meta) meta.tainted = wasTainted;
        }
    }

    const context = typeof SillyTavern !== 'undefined' ? SillyTavern?.getContext?.() : null;
    const evtTypes = context?.event_types;
    const registeredListeners = [];
    if (context?.eventSource && evtTypes) {
        const resetEvents = new Set([evtTypes.CHAT_CHANGED, evtTypes.CHAT_LOADED, evtTypes.CHARACTER_PAGE_LOADED].filter(Boolean));
        const events = [
            evtTypes.APP_READY,
            evtTypes.CHARACTER_PAGE_LOADED,
            evtTypes.CHAT_CHANGED,
            evtTypes.CHAT_LOADED,
            evtTypes.CHARACTER_EDITOR_OPENED,
            evtTypes.CHARACTER_FIRST_MESSAGE_SELECTED,
        ].filter(Boolean);

        events.forEach(ev => {
            try {
                const handler = () => {
                    restoreTaintedIfPending();
                    if (resetEvents.has(ev)) {
                        lastGreetingVal = null;
                        lastCharName = null;
                    }
                    setTimeout(syncLastValues, 50);
                };
                context.eventSource.on(ev, handler);
                registeredListeners.push([ev, handler]);
            } catch {}
        });

        // Lazy baseline initialization on first focus only (never overwrite baseline on input keystrokes)
        if (typeof $ === 'function') {
            $(document).off('.wsCharGuard').on('focus.wsCharGuard', '#firstmessage_textarea, #character_name_pole', function () {
                const greetingEl = document.getElementById('firstmessage_textarea');
                const nameEl = document.getElementById('character_name_pole');
                if (greetingEl && lastGreetingVal === null) lastGreetingVal = greetingEl.value;
                if (nameEl && lastCharName === null) lastCharName = nameEl.value;
            });
        }

        // Intercept CHARACTER_EDITED right before ST checks shouldRegenerateMessage
        if (evtTypes.CHARACTER_EDITED) {
            const onCharEdited = () => {
                try {
                    const ctx = SillyTavern.getContext();
                    const chat = ctx?.chat;
                    const meta = ctx?.chatMetadata;

                    // Only applies when chat has at most the initial greeting message
                    if (Array.isArray(chat) && chat.length <= 1 && (chat.length === 0 || (!chat[0]?.is_user && !chat[0]?.is_system))) {
                        if (meta && !meta.tainted) {
                            const currentGreetingEl = document.getElementById('firstmessage_textarea');
                            const currentNameEl = document.getElementById('character_name_pole');
                            const currentGreetingVal = currentGreetingEl ? currentGreetingEl.value : null;
                            const currentCharName = currentNameEl ? currentNameEl.value : null;

                            const activeId = document.activeElement?.id;
                            const isGreetingOrNameActive = (activeId === 'firstmessage_textarea' || activeId === 'character_name_pole');

                            const greetingChanged =
                                (lastGreetingVal !== null && currentGreetingVal !== null && currentGreetingVal !== lastGreetingVal) ||
                                (lastCharName !== null && currentCharName !== null && currentCharName !== lastCharName) ||
                                (lastGreetingVal === null && lastCharName === null && isGreetingOrNameActive);

                            if (!greetingChanged) {
                                // Temporarily set tainted to true so ST skips clearChat() & printMessages()
                                if (!taintedBackup || taintedBackup.meta !== meta) {
                                    taintedBackup = { meta, wasTainted: meta.tainted };
                                }
                                meta.tainted = true;
                                if (restoreTimer) clearTimeout(restoreTimer);
                                restoreTimer = setTimeout(restoreTaintedIfPending, 50);
                            } else {
                                lastGreetingVal = currentGreetingVal;
                                lastCharName = currentCharName;
                            }
                        }
                    }
                } catch (err) {
                    console.error('[CharSheetGuard] Error in CHARACTER_EDITED handler:', err);
                }
            };
            context.eventSource.on(evtTypes.CHARACTER_EDITED, onCharEdited);
            registeredListeners.push([evtTypes.CHARACTER_EDITED, onCharEdited]);
        }
    }

    window._wsCharGuardCleanup = () => {
        registeredListeners.forEach(([ev, fn]) => {
            try { context?.eventSource?.removeListener?.(ev, fn); } catch {}
        });
        if (typeof $ === 'function') $(document).off('.wsCharGuard');
        restoreTaintedIfPending();
        window._wsCharGuardCleanup = null;
    };

    if (context?.characterId !== undefined) {
        syncLastValues();
    }
}

export function initRegexGuard() {
    if (window._wsRegexGuardCleanup) window._wsRegexGuardCleanup();

    // ─── 1. Regex Preset Order Guard ──────────────────────────────────────
    const origSort = Array.prototype.sort;

    function isLiveRegexScriptArray(arr) {
        try {
            const ctx = typeof SillyTavern !== 'undefined' ? SillyTavern?.getContext?.() : null;
            if (!ctx) return false;
            if (arr === ctx.extensionSettings?.regex) return true;
            if (ctx.characterId !== undefined) {
                const scoped = ctx.characters?.[ctx.characterId]?.data?.extensions?.regex_scripts;
                if (arr === scoped) return true;
            }
            const presetScripts = ctx.getPresetManager?.()?.readPresetExtensionField?.({ path: 'regex_scripts' });
            if (arr === presetScripts) return true;
        } catch {
            return false;
        }
        return false;
    }

    function isRegexPresetApplyComparator(compareFn) {
        try {
            const src = Function.prototype.toString.call(compareFn);
            return src.includes('presetList') && (src.includes('findIndex') || src.includes('indexOf'));
        } catch {
            return false;
        }
    }

    const patchedSort = function (compareFn) {
        if (typeof compareFn === 'function' && this && this.length > 1) {
            const first = this[0];
            if (
                first &&
                typeof first === 'object' &&
                'findRegex' in first &&
                'scriptName' in first &&
                isLiveRegexScriptArray(this) &&
                isRegexPresetApplyComparator(compareFn)
            ) {
                return this;
            }
        }
        return origSort.call(this, compareFn);
    };

    Array.prototype.sort = patchedSort;

    // ─── 2. Static CSS overflow-anchor Suppression ────────────────────────
    const STYLE_ID = 'ws-regex-scroll-guard-style';
    if (typeof document !== 'undefined' && document.head) {
        let styleEl = document.getElementById(STYLE_ID);
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = STYLE_ID;
            document.head.appendChild(styleEl);
        }
        styleEl.textContent = [
            '#rm_extensions_block,',
            '#rm_extensions_block .stem--bodyContainer,',
            '#rm_extensions_block .stem--body,',
            '#rm_extensions_block .extensions_block,',
            '#regex_container,',
            '#saved_regex_scripts,',
            '#saved_scoped_scripts,',
            '#saved_preset_scripts {',
            '    overflow-anchor: none;',
            '}',
        ].join('\n');
    }

    // ─── Shared Scroll & User-Gesture Helpers ─────────────────────────────
    function captureOpenExtensionsScroll() {
        if (typeof document === 'undefined') return null;
        const drawer = document.getElementById('rm_extensions_block');
        const regex = document.getElementById('regex_container');
        if (!drawer || !drawer.classList?.contains('openDrawer') || !regex) return null;

        const saved = [];
        const seen = new Set();
        let cur = regex.parentElement;
        while (cur && cur !== document.documentElement) {
            if (!seen.has(cur) && (cur.scrollTop || 0) > 0) {
                seen.add(cur);
                saved.push([cur, cur.scrollTop]);
            }
            cur = cur.parentElement;
        }

        const root = document.scrollingElement || document.documentElement;
        if (root && !seen.has(root) && (root.scrollTop || 0) > 0) {
            seen.add(root);
            saved.push([root, root.scrollTop]);
        }

        return saved.length > 0 ? saved : null;
    }

    function restoreSavedScroll(saved) {
        if (!saved) return;
        for (const [el, top] of saved) {
            if (!el?.isConnected) continue;
            const maxTop = Math.max(0, (el.scrollHeight || 0) - (el.clientHeight || 0));
            const target = Math.min(top, maxTop);
            if (Math.abs((el.scrollTop || 0) - target) > 1) {
                el.scrollTop = target;
            }
        }
    }

    function createUserScrollCancel(onCancel) {
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
            return () => {};
        }
        let startY = null;
        let detached = false;

        const onTouchStart = (e) => {
            if (e?.touches?.length === 1) {
                startY = e.touches[0].clientY;
            } else {
                startY = null;
            }
        };

        const onTouchMove = (e) => {
            if (startY !== null && e?.touches?.length === 1) {
                if (Math.abs(e.touches[0].clientY - startY) > 8) {
                    trigger();
                }
            }
        };

        const onWheel = (e) => {
            if (Math.abs(e?.deltaY || 0) > 0) {
                trigger();
            }
        };

        const detach = () => {
            if (detached) return;
            detached = true;
            try { document.removeEventListener('touchstart', onTouchStart, true); } catch {}
            try { document.removeEventListener('touchmove', onTouchMove, true); } catch {}
            try { document.removeEventListener('wheel', onWheel, true); } catch {}
        };

        const trigger = () => {
            if (detached) return;
            detach();
            onCancel();
        };

        try {
            document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
            document.addEventListener('touchmove', onTouchMove, { capture: true, passive: true });
            document.addEventListener('wheel', onWheel, { capture: true, passive: true });
        } catch {}

        return detach;
    }

    // ─── 3. Synchronous $.fn.empty() Lock + Reload Session & Focus Guard ──
    const REGEX_LIST_IDS = new Set(['saved_regex_scripts', 'saved_scoped_scripts', 'saved_preset_scripts']);
    const emptyLocks = new Map();
    let activeEmptySession = null;
    let lastClosedDialog = null;
    let origEmpty = null;
    let patchedEmpty = null;
    let origFocus = null;
    let patchedFocus = null;

    function armEmptySessionSettle(session, delayMs) {
        if (session.settleTimer) clearTimeout(session.settleTimer);
        const elapsed = Date.now() - session.startedAt;
        const remainingCap = Math.max(50, 4000 - elapsed);
        const ms = Math.min(delayMs, remainingCap);
        session.settleTimer = setTimeout(() => {
            session.settleTimer = null;
            if (activeEmptySession === session) {
                endEmptySession(true);
            }
        }, ms);
    }

    function endEmptySession(shouldRestore) {
        const session = activeEmptySession;
        if (!session) return;
        activeEmptySession = null;

        if (shouldRestore) {
            restoreSavedScroll(session.saved);
        }

        if (session.settleTimer) {
            clearTimeout(session.settleTimer);
            session.settleTimer = null;
        }
        if (session.rafId !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(session.rafId);
            session.rafId = null;
        }
        for (const [el, fn] of session.scrollListeners) {
            try { el.removeEventListener('scroll', fn); } catch {}
        }
        session.scrollListeners.length = 0;

        try { session.detachGestureCancel?.(); } catch {}
        session.detachGestureCancel = null;

        if (session.chatChangedCtx && session.onChatChanged) {
            try {
                session.chatChangedCtx.eventSource?.removeListener?.(session.chatChangedEvent, session.onChatChanged);
            } catch {}
        }
        session.chatChangedCtx = null;
        session.onChatChanged = null;

        for (const [secEl, prevMinHeight] of session.sectionMinHeights) {
            if (secEl?.style) {
                secEl.style.minHeight = prevMinHeight;
            }
        }
        session.sectionMinHeights.length = 0;
    }

    function beginOrRefreshEmptySession() {
        if (typeof document === 'undefined') return null;
        const drawer = document.getElementById('rm_extensions_block');
        if (!drawer || !drawer.classList?.contains('openDrawer')) return null;

        const ctx = typeof SillyTavern !== 'undefined' ? SillyTavern?.getContext?.() : null;
        const hasChat = Boolean(ctx?.getCurrentChatId?.());

        if (activeEmptySession !== null) {
            restoreSavedScroll(activeEmptySession.saved);
            armEmptySessionSettle(activeEmptySession, activeEmptySession.sawChatChanged ? 450 : (hasChat ? 2000 : 400));
            return activeEmptySession;
        }

        let saved = captureOpenExtensionsScroll();
        if (lastClosedDialog && Date.now() <= lastClosedDialog.expiresAt) {
            const closedSaved = lastClosedDialog.saved;
            lastClosedDialog = null;
            if (closedSaved?.length) {
                if (!saved) {
                    saved = closedSaved;
                } else {
                    const merged = new Map(saved);
                    for (const [el, top] of closedSaved) {
                        const curTop = merged.get(el) || 0;
                        if (top > 0 && (curTop === 0 || curTop <= top)) {
                            merged.set(el, top);
                        } else if (!merged.has(el)) {
                            merged.set(el, top);
                        }
                    }
                    saved = [...merged.entries()];
                }
            }
        }

        if (!saved || saved.length === 0) return null;

        const sectionTargets = [
            document.getElementById('extensions_settings'),
            document.getElementById('extensions_settings2'),
            document.querySelector?.('#regex_container > .regex_settings') ?? null,
        ];
        const sectionMinHeights = [];
        for (const secEl of sectionTargets) {
            if (!secEl || !secEl.style) continue;
            const rectH = typeof secEl.getBoundingClientRect === 'function' ? secEl.getBoundingClientRect().height : 0;
            const h = rectH > 0 ? rectH : (secEl.offsetHeight || 0);
            if (h > 0) {
                sectionMinHeights.push([secEl, secEl.style.minHeight || '']);
                secEl.style.minHeight = `${h}px`;
            }
        }

        const session = {
            saved,
            startedAt: Date.now(),
            sawChatChanged: false,
            settleTimer: null,
            rafId: null,
            scrollListeners: [],
            sectionMinHeights,
            detachGestureCancel: null,
            chatChangedCtx: null,
            chatChangedEvent: null,
            onChatChanged: null,
        };
        activeEmptySession = session;

        const scheduleSessionRafRestore = () => {
            if (typeof requestAnimationFrame !== 'function' || session.rafId !== null) return;
            session.rafId = requestAnimationFrame(() => {
                session.rafId = null;
                if (activeEmptySession === session) {
                    restoreSavedScroll(session.saved);
                }
            });
        };

        for (const [el, savedTop] of saved) {
            if (!el || typeof el.addEventListener !== 'function') continue;
            const onGuardScroll = () => {
                if (activeEmptySession !== session) return;
                const maxTop = Math.max(0, (el.scrollHeight || 0) - (el.clientHeight || 0));
                const target = Math.min(savedTop, maxTop);
                if (Math.abs((el.scrollTop || 0) - target) > 1) {
                    el.scrollTop = target;
                }
                scheduleSessionRafRestore();
            };
            el.addEventListener('scroll', onGuardScroll, { passive: true });
            session.scrollListeners.push([el, onGuardScroll]);
        }

        const chatChangedEv = ctx?.event_types?.CHAT_CHANGED;
        if (ctx?.eventSource && chatChangedEv) {
            const onChatChanged = () => {
                if (activeEmptySession !== session) return;
                session.sawChatChanged = true;
                restoreSavedScroll(session.saved);
                scheduleSessionRafRestore();
                armEmptySessionSettle(session, 450);
            };
            try {
                ctx.eventSource.on(chatChangedEv, onChatChanged);
                session.chatChangedCtx = ctx;
                session.chatChangedEvent = chatChangedEv;
                session.onChatChanged = onChatChanged;
            } catch {}
        }

        session.detachGestureCancel = createUserScrollCancel(() => {
            if (activeEmptySession === session) {
                endEmptySession(false);
            }
        });

        armEmptySessionSettle(session, hasChat ? 2000 : 400);
        return session;
    }

    function releaseEmptyLock(el) {
        const entry = emptyLocks.get(el);
        if (entry) {
            try { entry.obs?.disconnect(); } catch {}
            if (entry.timer) clearTimeout(entry.timer);
            if (entry.rafId !== null && typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(entry.rafId);
            }
            emptyLocks.delete(el);
        }
        if (el?.style) {
            el.style.minHeight = '';
        }
    }

    function lockHeightBeforeEmpty(el) {
        if (el.childElementCount > 0) {
            const rectH = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect().height : 0;
            const h = rectH > 0 ? rectH : (el.offsetHeight || 0);
            if (h > 0 && el.style) {
                el.style.minHeight = `${h}px`;
            }
        }
        if (!el?.style?.minHeight) return;

        const prev = emptyLocks.get(el);
        if (prev) {
            try { prev.obs?.disconnect(); } catch {}
            if (prev.timer) clearTimeout(prev.timer);
            if (prev.rafId !== null && typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(prev.rafId);
            }
            emptyLocks.delete(el);
        }

        const entry = { obs: null, timer: null, rafId: null };

        if (typeof MutationObserver === 'function') {
            entry.obs = new MutationObserver(() => {
                if (el.childElementCount > 0) {
                    try { entry.obs?.disconnect(); } catch {}
                    entry.obs = null;
                    if (entry.timer) {
                        clearTimeout(entry.timer);
                        entry.timer = null;
                    }
                    if (typeof requestAnimationFrame === 'function') {
                        entry.rafId = requestAnimationFrame(() => {
                            entry.rafId = null;
                            if (emptyLocks.get(el) === entry) {
                                emptyLocks.delete(el);
                                if (el?.style) el.style.minHeight = '';
                                if (activeEmptySession) restoreSavedScroll(activeEmptySession.saved);
                            }
                        });
                    } else {
                        releaseEmptyLock(el);
                        if (activeEmptySession) restoreSavedScroll(activeEmptySession.saved);
                    }
                }
            });
            entry.obs.observe(el, { childList: true });
        }

        entry.timer = setTimeout(() => {
            if (emptyLocks.get(el) === entry) {
                releaseEmptyLock(el);
            }
        }, 1500);
        emptyLocks.set(el, entry);
    }

    if (typeof $ === 'function' && $.fn && typeof $.fn.empty === 'function') {
        origEmpty = $.fn.empty;
        patchedEmpty = function () {
            let session = null;
            if (this && this.length === 1) {
                const el = this[0];
                if (el && REGEX_LIST_IDS.has(el.id)) {
                    session = beginOrRefreshEmptySession();
                    lockHeightBeforeEmpty(el);
                }
            }
            const ret = origEmpty.call(this);
            if (session && activeEmptySession === session) {
                restoreSavedScroll(session.saved);
            }
            return ret;
        };
        $.fn.empty = patchedEmpty;
    }

    if (typeof HTMLElement !== 'undefined' && HTMLElement.prototype && typeof HTMLElement.prototype.focus === 'function') {
        origFocus = HTMLElement.prototype.focus;
        patchedFocus = function (...args) {
            if (
                activeEmptySession !== null &&
                this &&
                this.id === 'send_textarea' &&
                document.getElementById('rm_extensions_block')?.classList?.contains('openDrawer')
            ) {
                return;
            }
            return origFocus.apply(this, args);
        };
        HTMLElement.prototype.focus = patchedFocus;
    }

    // ─── 4. Synchronous Dialog showModal/close Scroll Preservation ────────
    const dialogScrollMap = new WeakMap();
    let activePostCloseCleanup = null;
    let origShowModal = null;
    let patchedShowModal = null;
    let origClose = null;
    let patchedClose = null;

    if (
        typeof HTMLDialogElement !== 'undefined' &&
        HTMLDialogElement.prototype &&
        typeof HTMLDialogElement.prototype.showModal === 'function' &&
        typeof HTMLDialogElement.prototype.close === 'function'
    ) {
        origShowModal = HTMLDialogElement.prototype.showModal;
        origClose = HTMLDialogElement.prototype.close;

        patchedShowModal = function () {
            if (this instanceof Element && this.classList?.contains('popup')) {
                const saved = captureOpenExtensionsScroll();
                if (saved) {
                    dialogScrollMap.set(this, saved);
                    const drawer = document.getElementById('rm_extensions_block');
                    const active = document.activeElement;
                    if (active instanceof HTMLElement && drawer?.contains?.(active) && typeof active.blur === 'function') {
                        active.blur();
                    }
                    const ret = origShowModal.call(this);
                    restoreSavedScroll(saved);
                    return ret;
                }
            }
            return origShowModal.call(this);
        };

        patchedClose = function (...args) {
            const saved = dialogScrollMap.get(this);
            if (saved) dialogScrollMap.delete(this);

            const ret = origClose.apply(this, args);

            if (saved) {
                restoreSavedScroll(saved);
                lastClosedDialog = { saved, expiresAt: Date.now() + 250 };
                if (activePostCloseCleanup) activePostCloseCleanup();

                let cleaned = false;
                let rafId = null;
                let timerId = null;
                let detachGesture = null;
                const vv = typeof window !== 'undefined' ? window.visualViewport : null;

                const onViewportResize = () => {
                    if (!cleaned) restoreSavedScroll(saved);
                };

                const cleanup = () => {
                    if (cleaned) return;
                    cleaned = true;
                    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
                        cancelAnimationFrame(rafId);
                        rafId = null;
                    }
                    if (timerId !== null) {
                        clearTimeout(timerId);
                        timerId = null;
                    }
                    if (vv && typeof vv.removeEventListener === 'function') {
                        try { vv.removeEventListener('resize', onViewportResize); } catch {}
                    }
                    try { detachGesture?.(); } catch {}
                    detachGesture = null;
                    if (activePostCloseCleanup === cleanup) {
                        activePostCloseCleanup = null;
                    }
                };

                activePostCloseCleanup = cleanup;

                if (typeof requestAnimationFrame === 'function') {
                    rafId = requestAnimationFrame(() => {
                        rafId = null;
                        if (!cleaned) restoreSavedScroll(saved);
                    });
                }
                if (vv && typeof vv.addEventListener === 'function') {
                    vv.addEventListener('resize', onViewportResize);
                }
                detachGesture = createUserScrollCancel(() => {
                    lastClosedDialog = null;
                    cleanup();
                });
                timerId = setTimeout(cleanup, vv ? 350 : 60);
            }

            return ret;
        };

        HTMLDialogElement.prototype.showModal = patchedShowModal;
        HTMLDialogElement.prototype.close = patchedClose;
    }

    // ─── 3. Regex Reload Toast Deduplication Guard ─────────────────────────
    // Switching Connection Profiles emits PRESET_CHANGED + MAIN_API_CHANGED (including
    // same-API transitions during CC ['api', 'preset', 'api'] commands), causing ST's
    // regex extension to pop notifyReloadCurrentChat() twice in a row.
    const toastCtx = typeof SillyTavern !== 'undefined' ? SillyTavern?.getContext?.() : null;
    const toastEventSource = toastCtx?.eventSource;
    const toastEvtTypes = toastCtx?.event_types;
    let lastMainApi = toastCtx?.mainApi ?? document.getElementById('main_api')?.value ?? null;
    let suppressSameApiMainChange = false;
    let lastRegexToastKey = '';
    let lastRegexToastAt = 0;
    const toastEventListeners = [];

    const bindEarlyListener = (ev, fn) => {
        if (!toastEventSource || !ev) return;
        try {
            if (typeof toastEventSource.makeFirst === 'function') {
                toastEventSource.makeFirst(ev, fn);
            } else if (typeof toastEventSource.prependListener === 'function') {
                toastEventSource.prependListener(ev, fn);
            } else if (typeof toastEventSource.on === 'function') {
                toastEventSource.on(ev, fn);
            } else {
                return;
            }
            toastEventListeners.push([ev, fn]);
        } catch {}
    };

    if (toastEventSource && toastEvtTypes) {
        bindEarlyListener(toastEvtTypes.MAIN_API_CHANGED, (payload) => {
            const nextApi = payload?.apiId ?? toastCtx?.mainApi ?? document.getElementById('main_api')?.value ?? null;
            if (lastMainApi !== null && nextApi === lastMainApi) {
                suppressSameApiMainChange = true;
                queueMicrotask(() => {
                    suppressSameApiMainChange = false;
                });
            } else {
                suppressSameApiMainChange = false;
            }
            if (nextApi !== null) lastMainApi = nextApi;
        });

        bindEarlyListener(toastEvtTypes.PRESET_CHANGED, () => {
            suppressSameApiMainChange = false;
        });
    }

    const origToastrInfo = (typeof window !== 'undefined' && typeof window.toastr?.info === 'function')
        ? window.toastr.info
        : null;
    let patchedToastrInfo = null;

    if (origToastrInfo) {
        patchedToastrInfo = function (message, title, options) {
            const isRegexReloadToast =
                (options && typeof options.onclick === 'function' && options.onclick.name === 'reloadCurrentChat') ||
                (/regex/i.test(String(title || '')) && options?.escapeHtml === false && options?.timeOut === 5000);

            if (isRegexReloadToast) {
                if (suppressSameApiMainChange) {
                    suppressSameApiMainChange = false;
                    return undefined;
                }
                const now = Date.now();
                const key = `${String(title || '')}\n${String(message || '')}`;
                if (key === lastRegexToastKey && (now - lastRegexToastAt < 2500)) {
                    return undefined;
                }
                lastRegexToastKey = key;
                lastRegexToastAt = now;
            }

            return origToastrInfo.apply(this, arguments);
        };
        window.toastr.info = patchedToastrInfo;
    }

    window._wsRegexGuardCleanup = () => {
        if (Array.prototype.sort === patchedSort) {
            Array.prototype.sort = origSort;
        }
        if (typeof document !== 'undefined') {
            document.getElementById(STYLE_ID)?.remove();
        }
        if (origEmpty && typeof $ === 'function' && $.fn?.empty === patchedEmpty) {
            $.fn.empty = origEmpty;
        }
        if (origFocus && typeof HTMLElement !== 'undefined' && HTMLElement.prototype?.focus === patchedFocus) {
            HTMLElement.prototype.focus = origFocus;
        }
        [...emptyLocks.keys()].forEach(el => releaseEmptyLock(el));
        endEmptySession(false);
        if (origShowModal && typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype?.showModal === patchedShowModal) {
            HTMLDialogElement.prototype.showModal = origShowModal;
        }
        if (origClose && typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype?.close === patchedClose) {
            HTMLDialogElement.prototype.close = origClose;
        }
        if (activePostCloseCleanup) {
            activePostCloseCleanup();
        }
        toastEventListeners.forEach(([ev, fn]) => {
            try { toastEventSource?.removeListener?.(ev, fn); } catch {}
        });
        if (origToastrInfo && typeof window !== 'undefined' && window.toastr?.info === patchedToastrInfo) {
            window.toastr.info = origToastrInfo;
        }
        lastClosedDialog = null;
        window._wsRegexGuardCleanup = null;
    };
}

export function initUiGuards() {
    initCharSheetGuard();
    initRegexGuard();
}

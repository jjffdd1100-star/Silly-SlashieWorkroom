// ─── textbox-snapshot.js ───────────────────────────────────────────────────
// 검색 가능한 텍스트박스의 24시간 임시 스냅샷 저장/불러오기/삭제 (ST user/files/slashie-textbox-snapshots.json).

export const SNAPSHOT_FILE_NAME = 'slashie-textbox-snapshots.json';
export const SNAPSHOT_FILE_PATH = `user/files/${SNAPSHOT_FILE_NAME}`;
export const SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000;

let _snapshots = {};
let _isLoaded = false;
let _loadPromise = null;
let _persistQueue = Promise.resolve();
let _serverFileExists = null;

function getContextSafe() {
    return typeof SillyTavern !== 'undefined' ? SillyTavern.getContext?.() : null;
}

function getAuthHeaders(ctx) {
    return typeof ctx?.getRequestHeaders === 'function'
        ? ctx.getRequestHeaders()
        : { 'Content-Type': 'application/json' };
}

function encodeBase64Utf8(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return btoa(binary);
}

/**
 * Remove invalid or expired (> 24h) snapshot entries in-place.
 * Returns true when at least one entry was removed.
 */
export function pruneExpiredSnapshots(store, now = Date.now()) {
    if (!store || typeof store !== 'object') return false;
    let removed = false;
    for (const [key, entry] of Object.entries(store)) {
        const ts = Number(entry?.updatedAt ?? entry?.savedAt);
        if (
            !entry ||
            typeof entry !== 'object' ||
            typeof entry.text !== 'string' ||
            !Number.isFinite(ts) ||
            ts <= 0 ||
            (now - ts) > SNAPSHOT_TTL_MS
        ) {
            delete store[key];
            removed = true;
        }
    }
    return removed;
}

async function checkSnapshotFileExists(ctx) {
    try {
        const res = await fetch('/api/files/verify', {
            method: 'POST',
            headers: getAuthHeaders(ctx),
            body: JSON.stringify({ urls: [SNAPSHOT_FILE_PATH] }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        return !!data?.[SNAPSHOT_FILE_PATH];
    } catch {
        return null;
    }
}

async function writeSnapshotFile() {
    pruneExpiredSnapshots(_snapshots);
    const ctx = getContextSafe();
    if (!ctx) return;

    const keys = Object.keys(_snapshots);
    if (!keys.length) {
        if (_serverFileExists === false) return;
        try {
            const res = await fetch('/api/files/delete', {
                method: 'POST',
                headers: getAuthHeaders(ctx),
                body: JSON.stringify({ path: SNAPSHOT_FILE_PATH }),
            });
            if (res.ok || res.status === 404) {
                _serverFileExists = false;
            }
        } catch (err) {
            console.warn('[Slashie Snapshot] File delete error:', err);
        }
        return;
    }

    try {
        const payload = JSON.stringify({ version: 1, items: _snapshots }, null, 2);
        const res = await fetch('/api/files/upload', {
            method: 'POST',
            headers: getAuthHeaders(ctx),
            body: JSON.stringify({
                name: SNAPSHOT_FILE_NAME,
                data: encodeBase64Utf8(payload),
            }),
        });
        if (res.ok) {
            _serverFileExists = true;
        } else {
            console.warn('[Slashie Snapshot] File upload failed:', res.status);
        }
    } catch (err) {
        console.warn('[Slashie Snapshot] File upload error:', err);
    }
}

function enqueuePersist() {
    _persistQueue = _persistQueue
        .then(() => writeSnapshotFile())
        .catch(err => console.warn('[Slashie Snapshot] Persist error:', err));
    return _persistQueue;
}

export async function loadTextboxSnapshots(force = false) {
    if (_isLoaded && !force) {
        if (pruneExpiredSnapshots(_snapshots)) {
            await enqueuePersist();
        }
        return _snapshots;
    }
    if (_loadPromise && !force) return _loadPromise;

    _loadPromise = (async () => {
        const ctx = getContextSafe();
        let next = {};
        if (ctx) {
            const exists = await checkSnapshotFileExists(ctx);
            _serverFileExists = exists;
            if (exists === true) {
                try {
                    const res = await fetch(`/${SNAPSHOT_FILE_PATH}?t=${Date.now()}`, { cache: 'no-store' });
                    if (res.ok) {
                        const parsed = await res.json();
                        const rawItems = (parsed && typeof parsed.items === 'object' && parsed.items) ? parsed.items : parsed;
                        if (rawItems && typeof rawItems === 'object' && !Array.isArray(rawItems)) {
                            next = { ...rawItems };
                        }
                    }
                } catch (err) {
                    console.warn('[Slashie Snapshot] Failed to read snapshot file:', err);
                }
            }
        }
        const pruned = pruneExpiredSnapshots(next);
        _snapshots = next;
        _isLoaded = true;
        if (pruned) {
            await enqueuePersist();
        }
        return _snapshots;
    })().finally(() => {
        _loadPromise = null;
    });

    return _loadPromise;
}

/**
 * Synchronously inspect cached snapshot for a target key (returns null if missing or expired).
 */
export function getTextboxSnapshotSync(key) {
    if (!key) return null;
    const entry = _snapshots[key];
    if (!entry) return null;
    const ts = Number(entry.updatedAt ?? entry.savedAt);
    if (!Number.isFinite(ts) || (Date.now() - ts) > SNAPSHOT_TTL_MS) {
        delete _snapshots[key];
        enqueuePersist();
        return null;
    }
    return entry;
}

export async function saveTextboxSnapshot(context, text) {
    if (!context?.key) return null;
    await loadTextboxSnapshots();
    const now = Date.now();
    const prev = _snapshots[context.key];
    const entry = {
        key: context.key,
        groupKey: context.groupKey || '',
        label: context.label || '텍스트박스',
        text: String(text ?? ''),
        savedAt: prev?.savedAt || now,
        updatedAt: now,
    };
    _snapshots[context.key] = entry;
    await enqueuePersist();
    return entry;
}

export async function deleteTextboxSnapshot(key) {
    if (!key) return false;
    await loadTextboxSnapshots();
    if (!Object.prototype.hasOwnProperty.call(_snapshots, key)) return false;
    delete _snapshots[key];
    await enqueuePersist();
    return true;
}

export function formatSnapshotTime(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return '';
    const d = new Date(n);
    const pad = v => String(v).padStart(2, '0');
    const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const diffMin = Math.max(0, Math.floor((Date.now() - n) / 60000));
    if (diffMin < 1) return `${clock} (방금)`;
    if (diffMin < 60) return `${clock} (${diffMin}분 전)`;
    const diffHr = Math.floor(diffMin / 60);
    return `${clock} (${diffHr}시간 전)`;
}

/**
 * Derive a stable storage key and human-readable label for a searchable textarea.
 */
export function resolveTextboxSnapshotContext(group, ta) {
    if (!ta) return null;
    const ctx = getContextSafe();
    const groupKey = group?.key || 'textbox';

    if (groupKey === 'customCSS') {
        return { key: 'customCSS', groupKey, label: '사용자 정의 CSS' };
    }

    if (groupKey === 'description' || groupKey === 'firstMessage') {
        const charId = ctx?.characterId;
        const charObj = (charId !== undefined && charId !== null) ? ctx?.characters?.[charId] : null;
        const charKey = charObj?.avatar || (charId !== undefined && charId !== null ? String(charId) : 'default');
        const charName = charObj?.name || '캐릭터';
        const suffix = groupKey === 'description' ? '캐릭터 설명' : '첫 메시지';
        return {
            key: `${groupKey}:${charKey}`,
            groupKey,
            label: `${charName} · ${suffix}`,
        };
    }

    if (groupKey === 'persona') {
        const selectedAvatar = (typeof document !== 'undefined')
            ? (document.querySelector('#user_avatar_block .avatar-container.selected, #user_avatar_block [data-avatar-id].selected')?.getAttribute('data-avatar-id')
                || ctx?.powerUserSettings?.default_persona
                || document.getElementById('your_name')?.textContent?.trim()
                || 'default')
            : 'default';
        const personaName = (typeof document !== 'undefined')
            ? (document.getElementById('your_name')?.textContent?.trim() || selectedAvatar || '페르소나')
            : '페르소나';
        return {
            key: `persona:${selectedAvatar}`,
            groupKey,
            label: `${personaName} · 페르소나`,
        };
    }

    if (groupKey === 'worldEntry') {
        const uid = (ta.id || '').replace(/^world_entry_content_/, '') || 'entry';
        const worldSel = typeof document !== 'undefined' ? document.getElementById('world_editor_select') : null;
        const worldKey = worldSel?.value || 'world';
        const worldTitle = worldSel?.selectedOptions?.[0]?.textContent?.trim() || '';
        const entryTitle = ta.closest?.('.world_entry')?.querySelector?.('input[name="comment"], textarea[name="comment"]')?.value?.trim() || '';
        const titlePart = entryTitle || `#${uid}`;
        return {
            key: `worldEntry:${worldKey}:${uid}`,
            groupKey,
            label: `로어북${worldTitle ? ` (${worldTitle})` : ''} · ${titlePart}`,
        };
    }

    if (groupKey === 'promptManagerEntry') {
        const saveBtn = typeof document !== 'undefined' ? document.getElementById('completion_prompt_manager_popup_entry_form_save') : null;
        const pmId = saveBtn?.getAttribute('data-pm-prompt')?.trim() || '';
        const promptName = (typeof document !== 'undefined' ? document.getElementById('completion_prompt_manager_popup_entry_form_name')?.value?.trim() : '') || '';
        return {
            key: `promptManagerEntry:${pmId || promptName || 'entry'}`,
            groupKey,
            label: `프롬프트 · ${promptName || pmId || '편집기'}`,
        };
    }

    return {
        key: `${groupKey}:${ta.id || 'default'}`,
        groupKey,
        label: '텍스트박스',
    };
}

/**
 * Reset in-memory snapshot cache (intended for test isolation).
 */
export function _resetSnapshotCacheForTest() {
    _snapshots = {};
    _isLoaded = false;
    _loadPromise = null;
    _persistQueue = Promise.resolve();
    _serverFileExists = null;
}

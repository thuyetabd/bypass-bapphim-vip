// ==UserScript==
// @name         Bapphim VIP By Thuyetpd
// @namespace    http://tampermonkey.net/
// @version      3.3
// @description  https://thuyetpd.blogspot.com/
// @match        https://bapphim.com/*
// @match        https://*.bapphim.com/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// ==/UserScript==

(function () {
    'use strict';

    const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    // ===== CONFIG =====
    const BYPASS_URL  = 'Key: 2028';
    const KEY_DOC_URL = 'https://anotepad.com/notes/w3q9fq6i';
    const STORAGE_KEY = 'bap_vip_auth_key';

    const VIP_UNTIL  = 2113831771996;
    const VIP_LABEL  = 'VIP Lifetime';
    const VIP_POINTS = 999999999;

    const AUTH_PATHS = ['/phim/api/auth/me', '/phim/api/auth/sync'];
    const MOVIE_PFX  = '/phim/api/cobe/movie/';

    // ===== VIP PATCH =====
    function patchMember(j) {
        if (!j || !j.member) return j;
        Object.assign(j.member, {
            isVip: true,
            vipUntil: VIP_UNTIL,
            vipPlanLabel: VIP_LABEL,
            popcornPoints: VIP_POINTS
        });
        return j;
    }

    function patchMovie(j) {
        if (!j || !j.movie) return j;
        if ('viewerIsVip' in j) j.viewerIsVip = true;
        if (Array.isArray(j.movie.servers)) {
            for (const s of j.movie.servers) {
                if ('vipLocked' in s) s.vipLocked = false;
                if ('vipOnly'   in s) s.vipOnly   = false;
            }
        }
        if (j.movie.vipLocked) j.movie.vipLocked = false;
        if (j.movie.vipOnly)   j.movie.vipOnly   = false;
        return j;
    }

    function kindOf(url) {
        if (AUTH_PATHS.some(p => url.includes(p))) return 'auth';
        if (url.includes(MOVIE_PFX)) return 'movie';
        return null;
    }

    function patch(j, kind) {
        return kind === 'auth' ? patchMember(j)
             : kind === 'movie' ? patchMovie(j)
             : j;
    }

    // ===== XHR =====
    const XHR = W.XMLHttpRequest.prototype;
    const origOpen = XHR.open;
    const origSend = XHR.send;

    XHR.open = function (method, url) {
        this._url = url;
        return origOpen.apply(this, arguments);
    };

    XHR.send = function (body) {
        const kind = kindOf(String(this._url || ''));
        if (kind) {
            this.addEventListener('load', function () {
                try {
                    const rt = this.responseType;
                    if (rt !== '' && rt !== 'text' && rt !== 'json') return;
                    const raw = rt === 'json' ? JSON.stringify(this.response) : this.responseText;
                    const data = patch(JSON.parse(raw), kind);
                    const text = JSON.stringify(data);
                    if (rt === 'json') {
                        Object.defineProperty(this, 'response', { value: data, configurable: true });
                    } else {
                        Object.defineProperty(this, 'responseText', { value: text, configurable: true });
                        Object.defineProperty(this, 'response',     { value: text, configurable: true });
                    }
                } catch (e) {}
            });
        }
        return origSend.apply(this, arguments);
    };

    // ===== FETCH =====
    const origFetch = W.fetch;
    W.fetch = async function (...args) {
        const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        const kind = kindOf(url);
        const resp = await origFetch.apply(this, args);
        if (!kind) return resp;
        try {
            const ct = resp.headers.get('content-type') || '';
            if (!ct.includes('json')) return resp;
            const data = patch(await resp.clone().json(), kind);
            return new W.Response(JSON.stringify(data), {
                status: resp.status,
                statusText: resp.statusText,
                headers: resp.headers
            });
        } catch (e) { return resp; }
    };

    // ===== POPUP KILLER =====
    const POPUP_RX = [
        /Chúc mừng.*VIP/i,
        /VIP.*đã được kích hoạt/i,
        /vừa được cộng.*VIP/i,
        /Bắp VIP 4K/i
    ];
    const POPUP_SEL = [
        '[role="dialog"]', '[role="alertdialog"]', '[role="alert"]',
        '.swal2-container', '.swal2-popup', '.toast', '.notification',
        '[class*="Modal" i]', '[class*="Popup" i]', '[class*="Toast" i]',
        '[class*="Dialog" i]', '[class*="Alert" i]', '[class*="Banner" i]',
        '[class*="Snackbar" i]'
    ];

    function killPopups() {
        for (const sel of POPUP_SEL) {
            document.querySelectorAll(sel).forEach(el => {
                if (el.dataset.bapKilled || el.closest('[data-bap-auth]')) return;
                const t = (el.textContent || '').slice(0, 800);
                if (POPUP_RX.some(p => p.test(t))) {
                    el.dataset.bapKilled = '1';
                    el.remove();
                }
            });
        }
    }

    (function watchPopups() {
        const start = () => {
            if (!document.body) { setTimeout(start, 50); return; }
            let queued = false;
            new MutationObserver(() => {
                if (queued) return;
                queued = true;
                requestAnimationFrame(() => { queued = false; killPopups(); });
            }).observe(document.body, { childList: true, subtree: true });
            killPopups();
        };
        start();
    })();

    // ===== AUTH =====
    function fetchNote() {
        return new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: KEY_DOC_URL,
                onload: (res) => {
                    if (res.status < 200 || res.status >= 300) return resolve(null);
                    const html = res.responseText || '';
                    const text = html
                        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
                        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
                        .replace(/<[^>]+>/g, ' ')
                        .replace(/&nbsp;/gi, ' ')
                        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
                        .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
                        .replace(/&amp;/gi, '&')
                        .replace(/&quot;/gi, '"')
                        .replace(/\s+/g, ' ');
                    const keyM  = text.match(/key\s*[:=]\s*([A-Za-z0-9_\-]+)/i);
                    const linkM = text.match(/(?:link\s*[:=]\s*)?(https?:\/\/\S+)/i);
                    resolve({
                        key:  keyM  ? keyM[1].trim() : null,
                        link: linkM ? linkM[1].replace(/[.,;]+$/, '') : null
                    });
                },
                onerror:   () => resolve(null),
                ontimeout: () => resolve(null),
                timeout: 15000
            });
        });
    }

    function showAuthPopup(bypassLink) {
        const url = bypassLink || BYPASS_URL;

        const overlay = document.createElement('div');
        overlay.dataset.bapAuth = '1';
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:2147483647;display:flex;align-items:center;justify-content:center;font-family:Consolas,monospace;';

        const box = document.createElement('div');
        box.style.cssText = 'width:90%;max-width:400px;background:#111;color:#0f0;border:1px solid #0f0;border-radius:6px;padding:20px;display:flex;flex-direction:column;gap:12px;';

        const title = document.createElement('div');
        title.textContent = '🔐 Xác thực Key';
        title.style.cssText = 'font-weight:bold;font-size:16px;text-align:center;';

        const desc = document.createElement('div');
        desc.textContent = 'Nhấn vào link bên dưới để lấy key, sau đó nhập vào ô:';
        desc.style.cssText = 'color:#ccc;font-size:12px;text-align:center;';

        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = '→ ' + url;
        link.style.cssText = 'color:#0ff;font-size:12px;text-align:center;text-decoration:underline;display:block;word-break:break-all;';

        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = 'Nhập key...';
        input.style.cssText = 'width:100%;padding:8px;background:#000;color:#0f0;border:1px solid #0f0;border-radius:3px;font-family:inherit;font-size:13px;box-sizing:border-box;';

        const btn = document.createElement('button');
        btn.textContent = 'Xác nhận';
        btn.style.cssText = 'padding:8px;background:#0f0;color:#000;border:none;border-radius:3px;font-weight:bold;cursor:pointer;font-size:13px;';

        const err = document.createElement('div');
        err.style.cssText = 'color:#f44;font-size:12px;text-align:center;min-height:18px;';

        const sig = document.createElement('div');
        sig.textContent = 'Code by Thuyetpd';
        sig.style.cssText = 'color:#555;font-size:11px;text-align:center;margin-top:4px;';

        box.appendChild(title);
        box.appendChild(desc);
        box.appendChild(link);
        box.appendChild(input);
        box.appendChild(btn);
        box.appendChild(err);
        box.appendChild(sig);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        input.focus();

        let checking = false;
        btn.onclick = async () => {
            if (checking) return;
            const val = input.value.trim();
            if (!val) { err.textContent = 'Vui lòng nhập key'; return; }
            checking = true;
            err.textContent = 'Đang kiểm tra...';
            btn.disabled = true;
            try {
                const note = await fetchNote();
                if (!note || !note.key) {
                    err.textContent = 'Không thể tải key. Thử lại sau.';
                    checking = false;
                    btn.disabled = false;
                    return;
                }
                if (val === note.key) {
                    GM_setValue(STORAGE_KEY, val);
                    overlay.remove();
                } else {
                    err.textContent = 'Key không đúng';
                    checking = false;
                    btn.disabled = false;
                }
            } catch (e) {
                err.textContent = 'Lỗi: ' + e.message;
                checking = false;
                btn.disabled = false;
            }
        };

        input.addEventListener('keydown', e => {
            if (e.key === 'Enter') btn.click();
        });
    }

    function checkAuth() {
        const saved = GM_getValue(STORAGE_KEY, null);

        const openPopup = (link) => {
            const start = () => {
                if (document.body) showAuthPopup(link);
                else setTimeout(start, 100);
            };
            start();
        };

        if (!saved) {
            fetchNote().then(note => openPopup(note?.link || null));
            return;
        }

        fetchNote().then(note => {
            if (note && note.key && note.key !== saved) {
                GM_setValue(STORAGE_KEY, null);
                openPopup(note.link || null);
            }
        });
    }

    GM_registerMenuCommand('🔑 Reset Auth', () => {
        GM_setValue(STORAGE_KEY, null);
        alert('Đã xóa key. Tải lại trang để nhập lại.');
    });

    checkAuth();
})();

/* Vela Notes AI — UI glue: floating panel, config, chat, proposals, native bridge. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  var doc = root.document || null;
  var api = root.VelaAI = root.VelaAI || {};
  var EXCL_KEY = 'vela.ai.excluded.v1';
  var VAULT_KEY = 'vela.ai.vault.v1';
  var WELCOME_CHIPS = [
    'Rapihin catatan saya.',
    'Ringkas catatan terakhir.',
    'Cari catatan tentang AI.',
    'Temukan hubungan antarcatatan.',
    'Analisis seluruh Vault saya.'
  ];
  var ERR_MANUAL = {
    key_required: 'Kunci API diperlukan untuk server baru.',
    invalid_model: 'Model wajib diisi.',
    store_failed: 'Gagal menyimpan kunci dengan aman. Coba lagi.',
    invalid: 'Konfigurasi tidak valid.'
  };

  var chatLog = [];
  var history = [];
  var turnSeq = 0;
  var cancelled = false;
  var pendingReq = {};
  var reqSeq = 0;
  var activeReqId = 0;
  var busy = false;
  var propSeq = 0;
  var ix = null;
  var vaultOn = true;
  var attachOn = false;
  var lastSources = [];
  var inited = false;
  var toastTimer = null;

  function $(id) { return doc ? doc.getElementById(id) : null; }
  function core() { return root.VelaAICore || {}; }
  function app() { return root.VelaApp || null; }
  function toast(msg) { var V = app(); if (V && V.toast) V.toast(msg); }

  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function ms(name) { return el('span', 'ms', name); }

  /* ---------- pure helpers ---------- */
  function modeOf(text) {
    var t = String(text == null ? '' : text).toLowerCase();
    if (/\b(rapihin|rapikan|format|rapi)\b/.test(t)) return 'organize';
    if (/\b(ringkas|ringkasan|rangkum|rangkuman|summar)/.test(t)) return 'summarize';
    if (/\b(hubungan|koneksi|kaitkan|wikilink|tautan)\b/.test(t)) return 'connect';
    return 'ask';
  }
  function styleOf(text) {
    var t = String(text == null ? '' : text).toLowerCase();
    if (/singkat/.test(t)) return 'short';
    if (/detail|rinci/.test(t)) return 'detailed';
    if (/\b(bullet|poin)\b/.test(t)) return 'bullet';
    if (/outline|kerangka/.test(t)) return 'outline';
    if (/konsep/.test(t)) return 'concepts';
    if (/definisi/.test(t)) return 'definitions';
    if (/tindakan|action|todo/.test(t)) return 'actions';
    return 'short';
  }
  function buildUserContent(text, ctx) {
    return String(text == null ? '' : text) + (ctx || '');
  }
  function today() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /* ---------- local prefs (no secrets here) ---------- */
  function readExcluded() {
    try {
      var a = JSON.parse(root.localStorage.getItem(EXCL_KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function writeExcluded(a) {
    try { root.localStorage.setItem(EXCL_KEY, JSON.stringify(a)); } catch (e) {}
  }
  function isExcluded(id) { return readExcluded().indexOf(id) !== -1; }
  function readVault() {
    try { return root.localStorage.getItem(VAULT_KEY) !== '0'; } catch (e) { return true; }
  }
  function writeVault(on) {
    try { root.localStorage.setItem(VAULT_KEY, on ? '1' : '0'); } catch (e) {}
  }

  /* ---------- native bridge ---------- */
  function onNative(reqId, json) {
    var p = pendingReq[reqId];
    if (!p) return;
    delete pendingReq[reqId];
    if (activeReqId === reqId) activeReqId = 0;
    var data;
    try { data = typeof json === 'string' ? JSON.parse(json) : json; }
    catch (e) { data = { ok: false, status: 0, error: 'malformed' }; }
    p.resolve(data || { ok: false, status: 0, error: 'malformed' });
  }

  function nativeCall(method, url, headers, body, apiKey, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!root.AndroidBridge || typeof root.AndroidBridge.aiRequest !== 'function') {
        reject({ code: 'not_configured' });
        return;
      }
      var id = ++reqSeq;
      var timer = setTimeout(function () {
        if (!pendingReq[id]) return;
        delete pendingReq[id];
        if (activeReqId === id) activeReqId = 0;
        try { root.AndroidBridge.aiCancel(id); } catch (e) {}
        reject({ code: 'timeout' });
      }, timeoutMs || 120000);
      pendingReq[id] = {
        resolve: function (r) { clearTimeout(timer); if (activeReqId === id) activeReqId = 0; resolve(r); },
        reject: function (e) { clearTimeout(timer); if (activeReqId === id) activeReqId = 0; reject(e); },
        timer: timer
      };
      activeReqId = id;
      try {
        root.AndroidBridge.aiRequest(id, method, url, JSON.stringify(headers || {}), body == null ? '' : String(body), apiKey || '');
      } catch (e) {
        clearTimeout(timer);
        delete pendingReq[id];
        if (activeReqId === id) activeReqId = 0;
        reject({ code: 'network' });
      }
    });
  }

  function stopActive() {
    if (!busy) return;
    var id = activeReqId;
    if (!id) return;
    if (pendingReq[id]) {
      var p = pendingReq[id];
      delete pendingReq[id];
      clearTimeout(p.timer);
      activeReqId = 0;
      try { if (root.AndroidBridge && root.AndroidBridge.aiCancel) root.AndroidBridge.aiCancel(id); } catch (e) {}
      p.reject({ code: 'cancelled' });
    } else {
      try { if (root.AndroidBridge && root.AndroidBridge.aiCancel) root.AndroidBridge.aiCancel(id); } catch (e) {}
    }
  }

  /* ---------- index / vault context ---------- */
  function readConfig() {
    var c = null;
    try {
      if (root.AndroidBridge && typeof root.AndroidBridge.aiConfig === 'function') c = JSON.parse(root.AndroidBridge.aiConfig());
    } catch (e) { c = null; }
    c = c || {};
    return {
      hasKey: !!c.hasKey,
      provider: c.provider === 'compatible' ? 'compatible' : 'openai',
      baseUrl: String(c.baseUrl || ''),
      model: String(c.model || ''),
      configured: !!c.configured
    };
  }

  function syncIndex() {
    var V = app();
    if (!V || typeof api.createIndex !== 'function') return null;
    try {
      if (V.flushBody) V.flushBody();
      if (!ix) ix = api.createIndex({ plainOf: V.plainOf });
      ix.sync(V.state.notes || [], readExcluded());
    } catch (e) {}
    return ix;
  }

  function vaultStats() {
    var V = app();
    var notes = (V && V.state.notes) || [];
    var excl = readExcluded();
    var titles = [], tagMap = {}, tags = [];
    notes.forEach(function (n) {
      if (excl.indexOf(n.id) !== -1) return;
      var t = String(n.title || '').trim();
      if (t) titles.push(t);
      try {
        var found = typeof api.extractTags === 'function' ? api.extractTags(n.source || '') : [];
        found.forEach(function (g) { tagMap[g] = 1; });
      } catch (e) {}
    });
    tags = Object.keys(tagMap).sort();
    return { tags: tags, titles: titles.slice(0, 8) };
  }

  function attachPick(picked) {
    var V = app();
    var n = V && V.current ? V.current() : null;
    if (!n || isExcluded(n.id)) return;
    for (var i = 0; i < picked.length; i++) if (picked[i].id === n.id) return;
    var tags = [];
    try { if (typeof api.extractTags === 'function') tags = api.extractTags(n.source || ''); } catch (e) {}
    var ex = '';
    try { if (ix && ix.excerpt) ex = ix.excerpt(n.id, [], 900) || ''; } catch (e) {}
    if (!ex) ex = String(n.source || '').slice(0, 900);
    picked.push({
      id: n.id, title: String(n.title || '').trim() || 'Tanpa judul', tags: tags,
      updatedAt: n.updatedAt || Date.now(), excerpt: ex, why: 'dilampirkan'
    });
  }

  /* ---------- panel open/close ---------- */
  function isOpen() {
    var p = $('aiPanel');
    return !!(p && p.classList.contains('open'));
  }
  function configVisible() {
    var cv = $('aiConfigView');
    return !!(cv && !cv.hidden);
  }
  function openPanel(opts) {
    opts = opts || {};
    if (!doc) return;
    var V = app();
    if (V && V.closeSheet) V.closeSheet();
    if (V && V.closeDrawer) V.closeDrawer();
    doc.body.classList.add('ai-open');
    var p = $('aiPanel'), s = $('aiScrim');
    if (p) { p.classList.add('open'); p.setAttribute('aria-hidden', 'false'); }
    if (s) s.classList.add('show');
    var fab = $('btnAi');
    if (fab) fab.setAttribute('aria-expanded', 'true');
    if (opts.config) showConfig(true);
    else { showConfig(false); renderMessages(); }
  }
  function closePanel() {
    if (!doc) return;
    doc.body.classList.remove('ai-open');
    var p = $('aiPanel'), s = $('aiScrim');
    if (p) { p.classList.remove('open'); p.setAttribute('aria-hidden', 'true'); }
    if (s) s.classList.remove('show');
    var fab = $('btnAi');
    if (fab) fab.setAttribute('aria-expanded', 'false');
  }
  function onBack() {
    if (!isOpen()) return false;
    if (configVisible()) { showConfig(false); return true; }
    closePanel();
    return true;
  }

  /* ---------- vault switch + attach toggle ---------- */
  function applyVaultUi() {
    var sw = $('aiVaultSwitch'), lab = $('aiVaultLabel'), at = $('aiAttach');
    if (sw) {
      sw.classList.toggle('on', vaultOn);
      sw.setAttribute('aria-checked', vaultOn ? 'true' : 'false');
    }
    if (lab) lab.textContent = vaultOn ? 'Akses Vault aktif' : 'Akses Vault nonaktif';
    if (at) {
      at.setAttribute('aria-pressed', attachOn ? 'true' : 'false');
      at.classList.toggle('on', attachOn);
      at.classList.toggle('disabled', !vaultOn);
    }
  }
  function toggleVault() {
    vaultOn = !vaultOn;
    writeVault(vaultOn);
    if (!vaultOn) attachOn = false;
    applyVaultUi();
    toast(vaultOn ? 'Akses Vault diaktifkan' : 'Akses Vault dinonaktifkan');
  }
  function toggleAttach() {
    if (!vaultOn) { toast('Aktifkan akses Vault untuk menyertakan catatan'); return; }
    attachOn = !attachOn;
    applyVaultUi();
  }
  function refreshExcludeUi() {
    var V = app();
    var n = V && V.current ? V.current() : null;
    var on = !!(n && isExcluded(n.id));
    var lab = $('optExcludeLabel');
    if (lab) lab.textContent = on ? 'Termasuk ke AI' : 'Kecualikan dari AI';
    var sw = $('excludeSwitch');
    if (sw) sw.classList.toggle('on', on);
  }
  function toggleExcluded() {
    var V = app();
    var n = V && V.current ? V.current() : null;
    if (!n) { toast('Tidak ada catatan aktif'); return; }
    var list = readExcluded();
    var i = list.indexOf(n.id);
    if (i === -1) { list.push(n.id); toast('Catatan dikecualikan dari AI'); }
    else { list.splice(i, 1); toast('Catatan diikutkan ke AI'); }
    writeExcluded(list);
    refreshExcludeUi();
    syncIndex();
  }

  /* ---------- small DOM helpers ---------- */
  function add(parent, child) { if (parent && child) parent.appendChild(child); return child; }
  function clear(n) { if (n) n.innerHTML = ''; }
  function scrollBottom() {
    var m = $('aiMessages');
    if (m) { try { m.scrollTop = m.scrollHeight; } catch (e) {} }
  }
  function coreDiffLines(a, b) { return core().diffLines ? core().diffLines(a, b) : []; }
  function coreDiffStats(ops) { return core().diffStats ? core().diffStats(ops) : { added: 0, removed: 0 }; }
  function coreDiffPreview(ops, n) { return core().diffPreview ? core().diffPreview(ops, n) : ops; }
  function errInfo(code) {
    try { return core().describeError ? core().describeError({ code: code }) : { code: code, title: String(code), message: '', retryable: false }; }
    catch (e) { return { code: code, title: 'Terjadi kesalahan', message: '', retryable: false }; }
  }
  function needsConfig(code) {
    return code === 'not_configured' || code === 'invalid_key' || code === 'model_not_found' || code === 'insufficient_quota' || code === 'endpoint_not_found';
  }

  /* ---------- messages ---------- */
  function renderWelcome(box) {
    var w = el('div', 'ai-welcome');
    add(w, el('h2', 'ai-welcome-title', 'Kenali pengetahuan Anda lebih dalam.'));
    add(w, el('p', 'ai-welcome-sub', 'Ask anything about your notes, organize your thoughts, or discover connections between ideas.'));
    var chips = el('div', 'ai-welcome-chips');
    WELCOME_CHIPS.forEach(function (c) {
      var b = el('button', 'ai-welcome-chip', c);
      b.type = 'button';
      b.addEventListener('click', function () { submitText(c); });
      add(chips, b);
    });
    add(w, chips);
    add(box, w);
  }

  function makeCiteNode(src) {
    var b = el('button', 'ai-cite', '[' + src.ref + ']');
    b.type = 'button';
    b.title = src.title || '';
    b.addEventListener('click', function () { openSource(src); });
    return b;
  }

  function isLatexLike(code) {
    var s = String(code || '').trim();
    if (!s || s.indexOf('\n') !== -1 || s.indexOf('$') !== -1) return false;
    if (/\\[a-zA-Z]{2,}/.test(s)) return true;
    if (/^[A-Za-z0-9\\{}()\[\]+\-*/=.,<>!|\s^_]+$/.test(s) && s.indexOf('^') !== -1) {
      if (/[a-z]{2,}\/[a-z]{2,}/i.test(s)) return false;
      return true;
    }
    return false;
  }

  function normalizeMathText(text) {
    var s = String(text == null ? '' : text);
    var blocks = [];
    s = s.replace(/```[\s\S]*?```/g, function (m) {
      blocks.push(m);
      return '\x00CB' + (blocks.length - 1) + '\x00';
    });
    s = s.replace(/\\\[([\s\S]*?)\\\]/g, function (_, inner) {
      return '\n$$\n' + inner.trim() + '\n$$\n';
    });
    s = s.replace(/\\\(([\s\S]*?)\\\)/g, function (_, inner) {
      var t = inner.trim();
      return t ? '$' + t + '$' : '';
    });
    s = s.replace(/`([^`\n]+)`/g, function (m, inner) {
      if (isLatexLike(inner)) return '$' + inner.trim() + '$';
      return m;
    });
    s = s.replace(/\x00CB(\d+)\x00/g, function (_, idx) {
      return blocks[Number(idx)] || '';
    });
    return s;
  }

  function replaceCitations(rootNode, map) {
    if (!doc || !rootNode) return;
    var skip = { CODE: 1, PRE: 1, BUTTON: 1, A: 1 };
    var nodes = [];
    (function walk(n) {
      if (!n) return;
      if (n.nodeType === 3) {
        if (n.nodeValue && /\[S\d+\]/.test(n.nodeValue)) nodes.push(n);
        return;
      }
      if (n.nodeType === 1 && !skip[n.tagName]) {
        for (var c = n.firstChild; c; c = c.nextSibling) walk(c);
      }
    })(rootNode);
    nodes.forEach(function (tn) {
      var val = tn.nodeValue;
      var re = /\[(S\d+)\]/g, last = 0, m;
      var frag = doc.createDocumentFragment();
      while ((m = re.exec(val))) {
        if (m.index > last) frag.appendChild(doc.createTextNode(val.slice(last, m.index)));
        var src = map[m[1]];
        if (src && src.id) frag.appendChild(makeCiteNode(src));
        else frag.appendChild(doc.createTextNode('[' + m[1] + ']'));
        last = re.lastIndex;
      }
      if (last < val.length) frag.appendChild(doc.createTextNode(val.slice(last)));
      if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
    });
  }

  function renderRich(bubble, text, sources) {
    if (!doc || !bubble) return;
    var map = {};
    (sources || []).forEach(function (s) { map[s.ref] = s; });
    var raw = String(text == null ? '' : text);
    var MD = root.VelaMD;
    if (MD && typeof MD.parse === 'function' && typeof MD.render === 'function') {
      var norm = normalizeMathText(raw);
      var html = MD.render(MD.parse(norm), { mode: 'preview', interactive: false });
      if (html) {
        bubble.innerHTML = html;
        replaceCitations(bubble, map);
        if (bubble.firstChild) return;
      }
    }
    var re = /\[(S\d+)\]/g, last = 0, m;
    while ((m = re.exec(raw))) {
      if (m.index > last) add(bubble, doc.createTextNode(raw.slice(last, m.index)));
      var src = map[m[1]];
      if (src && src.id) add(bubble, makeCiteNode(src));
      else add(bubble, doc.createTextNode('[' + m[1] + ']'));
      last = re.lastIndex;
    }
    if (last < raw.length) add(bubble, doc.createTextNode(raw.slice(last)));
    if (!bubble.firstChild) add(bubble, doc.createTextNode(raw));
  }

  function renderSourcesStrip(parent, cites) {
    if (!cites || !cites.length) return;
    var strip = el('div', 'ai-sources');
    cites.forEach(function (src) {
      var b = el('button', 'ai-src-chip');
      b.type = 'button';
      add(b, el('span', 'ai-src-ref', src.ref));
      add(b, el('span', 'ai-src-title', src.title || 'Tanpa judul'));
      b.addEventListener('click', function () { openSource(src); });
      add(strip, b);
    });
    add(parent, strip);
  }

  function renderPending(m) {
    var wrap = el('div', 'ai-pending');
    var dots = el('span', 'ai-dots');
    add(dots, el('i', '')); add(dots, el('i', '')); add(dots, el('i', ''));
    add(wrap, dots);
    var st = el('span', 'ai-status', m.status || 'Menghubungi penyedia\u2026');
    m._statusEl = st;
    add(wrap, st);
    return wrap;
  }

  function makeBtn(cls, label, fn) {
    var b = el('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }

  function renderError(m) {
    var wrap = el('div', 'ai-err');
    add(wrap, el('div', 'ai-err-title', m.error.title || 'Terjadi kesalahan'));
    if (m.error.message) add(wrap, el('div', 'ai-err-msg', m.error.message));
    var row = el('div', 'ai-err-actions');
    if (m.retryText && m.error.retryable) add(row, makeBtn('btn-outline sm', 'Coba lagi', function () { retryEntry(m); }));
    if (needsConfig(m.error.code)) add(row, makeBtn('btn-outline sm', 'Pengaturan AI', function () { showConfig(true); }));
    if (row.firstChild) add(wrap, row);
    return wrap;
  }

  function kindLabel(k) {
    if (k === 'create') return 'Catatan baru';
    if (k === 'rename') return 'Ganti judul';
    if (k === 'append') return 'Tambah konten';
    if (k === 'update') return 'Perbarui catatan';
    return 'Usulan';
  }

  function renderProposal(p) {
    var card = el('div', 'ai-prop' + (p.status && p.status !== 'pending' ? ' ai-prop-' + p.status : ''));
    var head = el('div', 'ai-prop-head');
    add(head, ms('edit_note'));
    add(head, el('span', 'ai-prop-kind', kindLabel(p.kind)));
    add(card, head);
    add(card, el('div', 'ai-prop-summary', p.summary || ''));
    if (p.kind === 'rename') {
      add(card, el('div', 'ai-prop-rename', (p.beforeTitle || 'Tanpa judul') + ' \u2192 ' + (p.afterTitle || '')));
    } else {
      var before = p.before != null ? String(p.before) : '';
      var after = p.after != null ? String(p.after) : String(p.source || '');
      if (!p._diffCache) {
        var ops = coreDiffLines(before, after);
        p._diffCache = { stats: coreDiffStats(ops), prev: coreDiffPreview(ops, 2) };
      }
      var stats = p._diffCache.stats;
      add(card, el('div', 'ai-prop-stats', '+' + stats.added + ' baris \u00b7 \u2212' + stats.removed + ' baris'));
      var diff = el('div', 'ai-diff');
      var prev = p._diffCache.prev;
      var max = 240, i;
      for (i = 0; i < prev.length && i < max; i++) {
        var op = prev[i];
        var sign = op.t === 'ins' ? '+' : (op.t === 'del' ? '\u2212' : (op.t === 'gap' ? '' : ' '));
        var ln = el('div', 'ai-diff-line ai-diff-' + op.t);
        add(ln, el('span', 'ai-diff-sign', sign));
        add(ln, el('span', 'ai-diff-text', op.text == null ? '' : op.text));
        add(diff, ln);
      }
      if (prev.length > max) add(diff, el('div', 'ai-diff-line ai-diff-gap', '\u2026 pratinjau dipendekkan \u2026'));
      add(card, diff);
    }
    var actions = el('div', 'ai-prop-actions');
    if (p.status === 'pending') {
      add(actions, makeBtn('btn-primary sm', 'Setujui', function () { applyProposal(p); }));
      add(actions, makeBtn('btn-outline sm', 'Tolak', function () { rejectProposal(p); }));
    } else if (p.status === 'applied') {
      add(actions, el('span', 'ai-prop-state', 'Diterapkan'));
      add(actions, makeBtn('btn-outline sm', 'Urungkan', function () { undoProposal(p); }));
    } else if (p.status === 'rejected') add(actions, el('span', 'ai-prop-state', 'Ditolak'));
    else if (p.status === 'undone') add(actions, el('span', 'ai-prop-state', 'Diurungkan'));
    else if (p.status === 'failed') add(actions, el('span', 'ai-prop-state', 'Gagal diterapkan'));
    add(card, actions);
    return card;
  }

  function renderMessages() {
    var box = $('aiMessages');
    if (!box) return;
    clear(box);
    if (!history.length) { renderWelcome(box); return; }
    history.forEach(function (m) {
      var animate = !m._shown || (!m.pending && m._shownPending);
      m._shown = true;
      m._shownPending = !!m.pending;
      var animCls = animate ? ' ai-msg-new' : '';
      if (m.role === 'user') {
        var u = el('div', 'ai-msg ai-msg-user' + animCls);
        add(u, el('div', 'ai-bubble ai-bubble-user', m.text));
        add(box, u);
        return;
      }
      var a = el('div', 'ai-msg ai-msg-ai' + animCls);
      var bubble;
      if (m.pending) {
        bubble = el('div', 'ai-bubble ai-bubble-ai');
        add(bubble, renderPending(m));
      } else if (m.error) {
        bubble = el('div', 'ai-bubble ai-bubble-ai');
        add(bubble, renderError(m));
      } else {
        if (!m._bubble) {
          m._bubble = el('div', 'ai-bubble ai-bubble-ai');
          renderRich(m._bubble, m.text || '', m.sources || []);
          renderSourcesStrip(m._bubble, m.cites || []);
        }
        bubble = m._bubble;
      }
      add(a, bubble);
      (m.proposals || []).forEach(function (p) { add(a, renderProposal(p)); });
      add(box, a);
    });
    scrollBottom();
  }

  /* ---------- context chips / citations ---------- */
  function renderCtxChips(list) {
    lastSources = list || [];
    var box = $('aiCtxChips');
    if (!box) return;
    clear(box);
    if (!lastSources.length) { box.hidden = true; return; }
    box.hidden = false;
    add(box, el('span', 'ai-chips-label', 'Konteks:'));
    lastSources.forEach(function (s) {
      var b = el('button', 'ai-chip', s.ref + ' \u00b7 ' + (s.title || 'Tanpa judul'));
      b.type = 'button';
      b.title = s.title || '';
      b.addEventListener('click', function () { openSource(s); });
      add(box, b);
    });
  }

  function openSource(src) {
    if (!src || !src.id) return;
    var V = app();
    var note = findNote(src.id);
    if (!V || !note) { toast('Catatan tidak ditemukan'); return; }
    if (V.selectNote) V.selectNote(src.id);
    closePanel();
  }

  /* ---------- proposals: apply / reject / undo ---------- */
  function findNote(id) {
    var V = app();
    var list = (V && V.state && V.state.notes) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function invalidateEditor() {
    var b = $('bodyInput');
    if (!b) return;
    try { delete b.dataset.src; delete b.dataset.noteId; } catch (e) { try { b.dataset.src = ''; b.dataset.noteId = ''; } catch (e2) {} }
  }
  function afterNoteChange() {
    var V = app();
    if (!V) return;
    invalidateEditor();
    if (V.render) V.render();
    if (V.saveNow) V.saveNow();
    syncIndex();
  }

  function applyProposal(p, silent) {
    if (!p || p.status !== 'pending') return;
    var V = app();
    if (!V || !V.state) { if (!silent) toast('Aplikasi belum siap'); return; }
    var notes = V.state.notes || [];
    if (p.kind === 'create') {
      var id = V.uid ? V.uid() : ('n' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36));
      var folder = String(p.folder || '').replace(/^\/+|\/+$/g, '').trim();
      if (folder && V.ensureFolderPath) {
        V.ensureFolderPath(folder, true);
        if (V.saveFolders) V.saveFolders();
      }
      var note = { id: id, title: p.title || 'Tanpa judul', source: p.source || '', updatedAt: Date.now(), folder: folder };
      notes.unshift(note);
      p.snap = { created: true, id: id };
      p.status = 'applied';
      if (V.selectNote) V.selectNote(id);
      else { V.state.currentId = id; afterNoteChange(); }
      syncIndex();
      if (!silent) toast('Catatan baru dibuat');
      renderMessages();
      return;
    }
    var target = findNote(p.noteId);
    if (!target) { p.status = 'failed'; renderMessages(); if (!silent) toast('Catatan target sudah tidak ada'); return; }
    p.snap = { id: target.id, title: target.title, source: target.source, updatedAt: target.updatedAt };
    if (p.kind === 'rename') target.title = p.afterTitle;
    else target.source = p.after != null ? p.after : target.source;
    target.updatedAt = Date.now();
    p.status = 'applied';
    afterNoteChange();
    if (!silent) toast(p.kind === 'rename' ? 'Judul diperbarui' : 'Catatan diperbarui');
    renderMessages();
  }

  function rejectProposal(p) {
    if (!p || p.status !== 'pending') return;
    p.status = 'rejected';
    renderMessages();
    toast('Usulan ditolak');
  }

  function undoProposal(p) {
    if (!p || p.status !== 'applied' || !p.snap) return;
    var V = app();
    if (!V || !V.state) return;
    var notes = V.state.notes || [];
    if (p.snap.created) {
      var i;
      for (i = 0; i < notes.length; i++) if (notes[i].id === p.snap.id) { notes.splice(i, 1); break; }
      if (V.state.currentId === p.snap.id) {
        V.state.currentId = notes.length ? notes[0].id : null;
        invalidateEditor();
        if (V.render) V.render();
        if (V.saveNow) V.saveNow();
        syncIndex();
      } else afterNoteChange();
      p.status = 'undone';
      toast('Pembuatan catatan diurungkan');
      renderMessages();
      return;
    }
    var n = findNote(p.snap.id);
    if (!n) { toast('Catatan sudah tidak ada'); p.status = 'failed'; renderMessages(); return; }
    n.title = p.snap.title;
    n.source = p.snap.source;
    n.updatedAt = p.snap.updatedAt;
    p.status = 'undone';
    afterNoteChange();
    toast('Perubahan diurungkan');
    renderMessages();
  }

  /* ---------- chat turn flow ---------- */
  function updateSendUi() {
    var b = $('aiSend'), ic = $('aiSendIcon'), lb = $('aiSendLabel');
    if (!b) return;
    if (busy) {
      b.classList.add('stop');
      b.setAttribute('aria-label', 'Hentikan');
      if (ic) ic.textContent = 'stop';
      if (lb) lb.textContent = 'Hentikan';
    } else {
      b.classList.remove('stop');
      b.setAttribute('aria-label', 'Kirim');
      if (ic) ic.textContent = 'arrow_upward';
      if (lb) lb.textContent = 'Kirim';
    }
  }

  function autoGrow(reset) {
    var inp = $('aiInput');
    if (!inp || !inp.style) return;
    inp.style.height = 'auto';
    if (reset) return;
    try { inp.style.height = Math.min(inp.scrollHeight || 40, 120) + 'px'; } catch (e) {}
  }

  function submitInput() {
    var inp = $('aiInput');
    if (!inp) return;
    var text = String(inp.value || '');
    if (!text.trim()) return;
    inp.value = '';
    autoGrow(true);
    submitText(text);
  }

  function submitText(raw) {
    var text = String(raw == null ? '' : raw).replace(/^\s+|\s+$/g, '');
    if (!text) return;
    if (busy) { toast('Tunggu jawaban atau hentikan dulu'); return; }
    history.push({ role: 'user', text: text.length > 4000 ? text.slice(0, 4000) : text });
    var sent = history[history.length - 1].text;
    if (!readConfig().configured) {
      history.push({ role: 'assistant', error: errInfo('not_configured'), retryText: sent, sources: [], cites: [], proposals: [] });
      renderMessages();
      return;
    }
    runTurn(sent);
  }

  function finishTurnError(entry, code, text) {
    entry.pending = false;
    entry.error = errInfo(code);
    entry.retryText = text || '';
    entry.sources = entry.sources || [];
    entry.cites = [];
    busy = false;
    activeReqId = 0;
    updateSendUi();
    renderMessages();
  }

  var FOLDER_TOOLS = [
    {
      type: 'function',
      function: {
        name: 'list_folders',
        description: 'Daftar semua folder dan subfolder yang ada di vault beserta jumlah catatannya.',
        parameters: { type: 'object', properties: {}, required: [] }
      }
    },
    {
      type: 'function',
      function: {
        name: 'make_folder',
        description: 'Buat folder baru atau subfolder bertingkat (mis. "Fisika" atau "Fisika/Mekanika") langsung di vault.',
        parameters: {
          type: 'object',
          properties: { folder: { type: 'string', description: 'Nama atau path folder' } },
          required: ['folder']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'move_to_folder',
        description: 'Masukkan atau pindahkan catatan ke folder tertentu (kosongkan folder untuk memindahkan ke luar folder).',
        parameters: {
          type: 'object',
          properties: {
            target: { type: 'string', description: 'Judul atau id catatan' },
            folder: { type: 'string', description: 'Nama/path folder tujuan, atau "" untuk keluar folder' }
          },
          required: ['target', 'folder']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'notes_in_folder',
        description: 'Daftar catatan di dalam folder tertentu.',
        parameters: {
          type: 'object',
          properties: { folder: { type: 'string', description: 'Nama/path folder (kosong untuk catatan tanpa folder)' } },
          required: []
        }
      }
    }
  ];

  function resolveAppNote(target) {
    var V = app();
    var notes = (V && V.state && V.state.notes) || [];
    var t = String(target == null ? '' : target).trim();
    if (!t) return null;
    var i;
    for (i = 0; i < notes.length; i++) if (notes[i].id === t) return notes[i];
    if (ix && ix.resolve) {
      var d = ix.resolve(t);
      if (d) {
        for (i = 0; i < notes.length; i++) if (notes[i].id === d.id) return notes[i];
      }
    }
    var low = t.toLowerCase();
    for (i = 0; i < notes.length; i++) {
      if (String(notes[i].title || '').trim().toLowerCase() === low) return notes[i];
    }
    return null;
  }

  function runFolderTool(name, args) {
    if (!vaultOn) return { ok: false, error: 'vault_off', message: 'Akses Vault sedang dimatikan.' };
    var V = app();
    if (!V || !V.state) return { ok: false, error: 'not_ready', message: 'Aplikasi belum siap.' };
    if (typeof args === 'string') {
      try { args = args.trim() ? JSON.parse(args) : {}; } catch (e) { args = {}; }
    }
    args = args || {};
    var notes = V.state.notes || [];
    var folders = V.state.folders || [];
    if (name === 'list_folders') {
      var counts = {};
      notes.forEach(function (n) {
        var f = n.folder || '';
        counts[f] = (counts[f] || 0) + 1;
      });
      return {
        ok: true,
        folders: folders.map(function (f) { return { name: f.name, notes: counts[f.name] || 0 }; }),
        rootNotes: counts[''] || 0
      };
    }
    if (name === 'make_folder') {
      var path = String(args.folder || '').replace(/^\/+|\/+$/g, '').trim();
      if (!path) return { ok: false, error: 'invalid_args', message: 'Nama folder wajib diisi.' };
      if (V.ensureFolderPath) V.ensureFolderPath(path, true);
      else folders.push({ name: path, open: true });
      if (V.saveFolders) V.saveFolders();
      if (V.renderList) V.renderList();
      return { ok: true, folder: path, message: 'Folder "' + path + '" siap digunakan.' };
    }
    if (name === 'move_to_folder') {
      var note = resolveAppNote(args.target);
      if (!note) return { ok: false, error: 'not_found', message: 'Catatan tidak ditemukan.' };
      var dest = String(args.folder == null ? '' : args.folder).replace(/^\/+|\/+$/g, '').trim();
      if (dest) {
        if (V.ensureFolderPath) V.ensureFolderPath(dest, true);
        if (V.saveFolders) V.saveFolders();
      }
      note.folder = dest;
      note.updatedAt = Date.now();
      if (V.saveNow) V.saveNow();
      if (V.renderList) V.renderList();
      return {
        ok: true, id: note.id, title: note.title || 'Tanpa judul', folder: dest,
        message: dest ? ('Catatan dipindahkan ke folder "' + dest + '".') : 'Catatan dipindahkan ke luar folder.'
      };
    }
    if (name === 'notes_in_folder') {
      var fpath = String(args.folder == null ? '' : args.folder).replace(/^\/+|\/+$/g, '').trim();
      var list = notes.filter(function (n) { return (n.folder || '') === fpath; }).map(function (n) {
        return { id: n.id, title: n.title || 'Tanpa judul', folder: n.folder || '', updatedAt: n.updatedAt };
      });
      return { ok: true, folder: fpath, count: list.length, notes: list };
    }
    return null;
  }

  function runTurn(text) {
    var V = app();
    var C = root.VelaAICore || {};
    var entry = { role: 'assistant', pending: true, status: 'Menghubungi penyedia\u2026', text: '', cites: [], sources: [], proposals: [] };
    history.push(entry);
    var myTurn = ++turnSeq;
    cancelled = false;
    busy = true;
    updateSendUi();
    renderMessages();
    if (!readConfig().configured) { finishTurnError(entry, 'not_configured', text); return; }
    if (!C.createSources || !C.runAgent || !C.systemPrompt) { finishTurnError(entry, 'unknown', text); return; }
    syncIndex();
    var sources = C.createSources();
    var picked = [];
    if (vaultOn && ix) {
      var curId = V && V.current && V.current() ? V.current().id : null;
      try { picked = C.retrieve(ix, text, { currentId: curId, vaultAccess: true, limit: 4 }) || []; } catch (e) { picked = []; }
      if (attachOn) { try { attachPick(picked); } catch (e2) {} }
    }
    var stats = vaultStats();
    var ctx = '';
    if (picked.length && C.contextBlock) {
      try { ctx = C.contextBlock(picked, sources, ix, stats) || ''; } catch (e3) { ctx = ''; }
    }
    var refs = sources.list().map(function (s) { return s.ref; });
    var sourcesNote = refs.length
      ? 'Label sumber yang valid untuk jawaban ini: ' + refs.join(', ') + '.'
      : 'Tidak ada catatan yang disertakan pada giliran ini; jangan memakai sitasi [S#].';
    var system = C.systemPrompt({ mode: modeOf(text), vaultAccess: vaultOn, summaryStyle: styleOf(text), sourcesNote: sourcesNote, now: today(), autoApply: true });
    var messages = chatLog.slice(-8).concat([{ role: 'user', content: buildUserContent(text, ctx) }]);
    var tools = (vaultOn && C.TOOL_SPECS) ? C.TOOL_SPECS.concat(FOLDER_TOOLS) : [];
    renderCtxChips(sources.list());

    var toolCtx = {
      index: ix, sources: sources, vaultAccess: vaultOn, autoApply: true,
      onProposal: function (p) {
        entry.proposals.push(p);
        applyProposal(p, true);
        if (myTurn === turnSeq) renderMessages();
      },
      nextProposalId: function () { return 'p' + (++propSeq); }
    };

    function chat(msgs, tl) {
      if (cancelled || myTurn !== turnSeq) return Promise.reject({ code: 'cancelled' });
      var cur = readConfig();
      if (!cur.configured) return Promise.reject({ code: 'not_configured' });
      var req;
      try { req = C.buildChatRequest(cur, msgs, tl); }
      catch (e) { return Promise.reject({ code: 'bad_request' }); }
      return nativeCall('POST', req.url, req.headers, req.body, '', 120000).then(function (res) {
        if (!res) return Promise.reject({ code: 'malformed' });
        if (res.ok) {
          var parsed = C.parseChatResponse(res.body);
          if (parsed && parsed.ok) return { ok: true, content: parsed.content, toolCalls: parsed.toolCalls, finishReason: parsed.finishReason };
          return Promise.reject((parsed && parsed.error) || { code: 'malformed' });
        }
        if (res.status === 0) return Promise.reject({ code: res.error || 'network' });
        return Promise.reject({ code: C.httpErrorCode(res.status, res.body) });
      });
    }

    function onEvent(ev) {
      if (!ev || myTurn !== turnSeq) return;
      if (ev.type === 'status') entry.status = ev.text || 'Menyusun jawaban\u2026';
      else if (ev.type === 'tool') entry.status = ev.ok ? 'Langkah selesai: ' + ev.name : 'Menangani tool: ' + ev.name;
      if (entry.pending) {
        if (entry._statusEl && entry._statusEl.isConnected) entry._statusEl.textContent = entry.status;
        else renderMessages();
      }
    }

    Promise.resolve(C.runAgent({
      system: system, messages: messages, tools: tools, maxIters: 6,
      chat: chat, onEvent: onEvent,
      execute: function (name, args) {
        var fr = runFolderTool(name, args);
        if (fr) return fr;
        return C.runTool(toolCtx, name, args);
      }
    })).then(function (res) {
      if (myTurn !== turnSeq) return;
      if (res && res.ok) {
        var ex = C.extractCitations ? C.extractCitations(res.content || '', sources) : { text: res.content || '', citations: [] };
        busy = false;
        activeReqId = 0;
        entry.pending = false;
        entry.status = '';
        entry.text = ex.text;
        entry.cites = ex.citations || [];
        entry.sources = sources.list();
        chatLog.push({ role: 'user', content: text });
        chatLog.push({ role: 'assistant', content: ex.text });
        if (chatLog.length > 16) chatLog = chatLog.slice(-16);
        updateSendUi();
        renderMessages();
      } else {
        var code = (res && res.error && res.error.code) || 'unknown';
        finishTurnError(entry, code, text);
      }
    }).catch(function (e) {
      if (myTurn !== turnSeq) return;
      finishTurnError(entry, (e && (e.code || e.error)) || 'unknown', text);
    });
  }

  function retryEntry(m) {
    if (busy) { toast('Tunggu jawaban atau hentikan dulu'); return; }
    var i = history.indexOf(m);
    if (i === -1) return;
    var text = m.retryText || '';
    history.splice(i, 1);
    if (!text) { renderMessages(); return; }
    if (!readConfig().configured) {
      history.push({ role: 'assistant', error: errInfo('not_configured'), retryText: text, sources: [], cites: [], proposals: [] });
      renderMessages();
      return;
    }
    runTurn(text);
  }

  function cancelTurn() {
    if (!busy) return;
    cancelled = true;
    stopActive();
    toast('Menghentikan\u2026');
  }

  function clearChat() {
    if (busy) {
      cancelled = true;
      turnSeq++;
      stopActive();
      busy = false;
      updateSendUi();
    }
    history = [];
    chatLog = [];
    renderMessages();
    renderCtxChips([]);
  }

  /* ---------- config view ---------- */
  function provInfo(id) {
    var C = core();
    try {
      if (C.providerById) { var p = C.providerById(id); if (p) return p; }
      if (C.PROVIDERS) for (var i = 0; i < C.PROVIDERS.length; i++) if (C.PROVIDERS[i].id === id) return C.PROVIDERS[i];
    } catch (e) {}
    return id === 'compatible'
      ? { id: 'compatible', label: 'OpenAI-compatible', baseUrl: '', hint: '' }
      : { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', hint: '' };
  }
  function setTestMsg(text, kind) {
    var m = $('aiTestMsg');
    if (!m) return;
    m.textContent = text || '';
    m.className = 'ai-hint' + (kind ? ' ' + kind : '');
  }
  function errText(code) {
    var inf = errInfo(code);
    var t = inf.title && inf.title !== code ? inf.title + '. ' : '';
    var msg = inf.message || '';
    if (!msg && ERR_MANUAL[code]) msg = ERR_MANUAL[code];
    if (!t && !msg) return (ERR_MANUAL.invalid || 'Konfigurasi tidak valid.');
    return (t + msg).replace(/\.\s*\./g, '.').replace(/^\s+|\s+$/g, '');
  }
  function resetModelSelect() {
    var sel = $('aiModelSelect');
    if (!sel) return;
    sel.innerHTML = '';
    var o = doc.createElement('option');
    o.value = '';
    o.textContent = 'Pilih model...';
    sel.appendChild(o);
  }
  function fillModelSelect(models, current) {
    var sel = $('aiModelSelect');
    if (!sel) return;
    resetModelSelect();
    models.forEach(function (m) {
      var o = doc.createElement('option');
      o.value = m;
      o.textContent = m;
      sel.appendChild(o);
    });
    if (current && models.indexOf(current) !== -1) sel.value = current;
  }
  function fillConfigForm() {
    var cfg = readConfig();
    var prov = $('aiProv'), base = $('aiBaseUrl'), model = $('aiModel'), key = $('aiKey'), disc = $('aiDisconnect');
    var pi = provInfo(cfg.provider);
    if (prov) prov.value = cfg.provider;
    if (base) base.value = cfg.baseUrl || (cfg.provider === 'openai' ? pi.baseUrl : '');
    if (model) model.value = cfg.model || '';
    if (key) {
      key.value = '';
      key.placeholder = cfg.hasKey ? 'Kunci tersimpan \u2014 kosongkan untuk mempertahankan' : 'Tempel kunci API di sini';
    }
    if (disc) disc.hidden = !cfg.hasKey;
    var hint = $('aiProvHint');
    if (hint) hint.textContent = pi.hint || '';
    var kh = $('aiKeyHint');
    if (kh) kh.textContent = cfg.hasKey
      ? 'Kunci API tersimpan terenkripsi di perangkat. Isi hanya jika ingin mengganti.'
      : 'Kunci disimpan terenkripsi di perangkat (Android Keystore) dan tidak pernah ditampilkan kembali.';
    resetModelSelect();
    setTestMsg('', '');
  }
  function triggerViewAnim(node, cls) {
    if (!node) return;
    node.classList.remove('ai-view-in', 'ai-view-back');
    void node.offsetWidth;
    node.classList.add(cls);
  }
  function showConfig(on) {
    var cv = $('aiConfigView'), chat = $('aiChatView'), bar = $('aiVaultBar');
    var p = $('aiPanel');
    var wasConfig = !!(p && p.classList.contains('ai-config-on'));
    if (cv) cv.hidden = !on;
    if (chat) chat.hidden = !!on;
    if (bar) bar.hidden = !!on;
    if (p) p.classList.toggle('ai-config-on', !!on);
    if (on && !wasConfig) triggerViewAnim(cv, 'ai-view-in');
    else if (!on && wasConfig) triggerViewAnim(chat, 'ai-view-back');
    var bk = $('aiBack'), bi = $('aiBackIcon');
    if (bk) bk.setAttribute('aria-label', on ? 'Kembali' : 'Tutup panel Vela AI');
    if (bi) bi.textContent = on ? 'arrow_back' : 'open_in_full';
    if (on) fillConfigForm();
  }
  function formValues() {
    var prov = $('aiProv') ? $('aiProv').value : 'openai';
    prov = prov === 'compatible' ? 'compatible' : 'openai';
    var base = $('aiBaseUrl') ? String($('aiBaseUrl').value || '').trim() : '';
    if (!base && prov === 'openai') base = provInfo('openai').baseUrl;
    var model = $('aiModel') ? String($('aiModel').value || '').trim() : '';
    var key = $('aiKey') ? String($('aiKey').value || '').trim() : '';
    return { provider: prov, baseUrl: base, model: model, key: key };
  }
  function onProvChange() {
    var prov = $('aiProv') ? $('aiProv').value : 'openai';
    var pi = provInfo(prov);
    var hint = $('aiProvHint');
    if (hint) hint.textContent = pi.hint || '';
    var base = $('aiBaseUrl');
    if (base) {
      var val = String(base.value || '').trim();
      if (prov === 'openai') { if (!val) base.value = pi.baseUrl; }
      else if (val === provInfo('openai').baseUrl) base.value = '';
    }
    resetModelSelect();
    setTestMsg('', '');
  }
  function testConnection() {
    var C = core();
    var btn = $('aiFetchModels');
    if (!C.validateConfig || !C.buildModelsRequest) { setTestMsg('Modul AI tidak lengkap.', 'err'); return; }
    var f = formValues();
    var v = C.validateConfig({ provider: f.provider, baseUrl: f.baseUrl, model: 'x' });
    if (!v || !v.ok) { setTestMsg(errText((v && v.error) || 'invalid'), 'err'); return; }
    var req;
    try { req = C.buildModelsRequest({ provider: v.config.provider, baseUrl: v.config.baseUrl, model: 'x' }); }
    catch (e) { setTestMsg(errText('invalid'), 'err'); return; }
    setTestMsg('Menguji koneksi\u2026', '');
    if (btn) btn.disabled = true;
    function done() { if (btn) btn.disabled = false; }
    nativeCall('GET', req.url, req.headers, '', f.key, 45000).then(function (res) {
      done();
      if (!res) { setTestMsg(errText('malformed'), 'err'); return; }
      if (!res.ok) {
        var code = res.status === 0 ? (res.error || 'network') : C.httpErrorCode(res.status, res.body);
        setTestMsg(errText(code), 'err');
        return;
      }
      var parsed = C.parseModelsResponse(res.body);
      if (!parsed || !parsed.ok) { setTestMsg(errText('malformed'), 'err'); return; }
      var models = parsed.models || [];
      fillModelSelect(models, $('aiModel') ? String($('aiModel').value || '').trim() : '');
      if (models.length) setTestMsg('Terhubung. ' + models.length + ' model tersedia.', 'ok');
      else setTestMsg('Terhubung, tetapi daftar model kosong. Ketik ID model secara manual.', 'ok');
    }).catch(function (e) {
      done();
      setTestMsg(errText((e && (e.code || e.error)) || 'network'), 'err');
    });
  }
  function saveConfig() {
    var C = core();
    var f = formValues();
    if (C.validateConfig) {
      var v = C.validateConfig({ provider: f.provider, baseUrl: f.baseUrl, model: f.model });
      if (!v || !v.ok) { setTestMsg(errText((v && v.error) || 'invalid'), 'err'); return; }
    }
    if (!root.AndroidBridge || typeof root.AndroidBridge.aiSaveConfig !== 'function') { setTestMsg(errText('store_failed'), 'err'); return; }
    var res = null;
    try { res = JSON.parse(root.AndroidBridge.aiSaveConfig(JSON.stringify({ provider: f.provider, baseUrl: f.baseUrl, model: f.model, apiKey: f.key })) || '{}'); }
    catch (e) { res = null; }
    if (res && res.ok) {
      if ($('aiKey')) $('aiKey').value = '';
      setTestMsg('', '');
      toast('AI Agent terhubung');
      showConfig(false);
      renderMessages();
      return;
    }
    var code = (res && res.error) || 'invalid';
    setTestMsg(ERR_MANUAL[code] || errText(code), 'err');
    if (code === 'invalid_key' || code === 'key_required' || code === 'store_failed') { if ($('aiKey')) $('aiKey').focus(); }
  }
  function disconnectKey() {
    if (!root.AndroidBridge || typeof root.AndroidBridge.aiClearKey !== 'function') return;
    var res = null;
    try { res = JSON.parse(root.AndroidBridge.aiClearKey() || '{}'); } catch (e) { res = null; }
    if (res && res.ok) { toast('Kunci API diputus'); fillConfigForm(); }
    else setTestMsg('Gagal memutus kunci. Coba lagi.', 'err');
  }

  /* ---------- init / wiring ---------- */
  function bind(id, ev, fn, keyActivate) {
    var n = $(id);
    if (!n) return;
    n.addEventListener(ev, function (e) {
      if (keyActivate && e.key !== 'Enter' && e.key !== ' ') return;
      if (keyActivate) e.preventDefault();
      fn(e);
    });
  }
  function init() {
    if (inited || !doc) return;
    inited = true;
    vaultOn = readVault();
    applyVaultUi();
    refreshExcludeUi();
    renderMessages();
    updateSendUi();
    bind('btnAi', 'click', function () { if (isOpen()) closePanel(); else openPanel(); });
    bind('btnConnectAi', 'click', function () { openPanel({ config: true }); });
    bind('aiScrim', 'click', function () { closePanel(); });
    bind('aiBack', 'click', function () { onBack(); });
    bind('aiConfigBtn', 'click', function () { showConfig(!configVisible()); });
    bind('aiClear', 'click', clearChat);
    bind('aiSend', 'click', function () { if (busy) cancelTurn(); else submitInput(); });
    bind('aiInput', 'input', function () { autoGrow(); });
    bind('aiInput', 'keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (!busy) submitInput();
      }
    });
    bind('aiAttach', 'click', toggleAttach);
    bind('aiVaultSwitch', 'click', toggleVault);
    bind('aiVaultSwitch', 'keydown', toggleVault, true);
    bind('optExclude', 'click', function () {
      toggleExcluded();
      var V = app();
      if (V && V.closeSheet) V.closeSheet();
    });
    bind('btnMore', 'click', refreshExcludeUi);
    bind('btnSettings', 'click', refreshExcludeUi);
    bind('aiProv', 'change', onProvChange);
    bind('aiFetchModels', 'click', testConnection);
    bind('aiModelSelect', 'change', function () {
      var s = $('aiModelSelect'), m = $('aiModel');
      if (s && m && s.value) m.value = s.value;
    });
    bind('aiSave', 'click', saveConfig);
    bind('aiDisconnect', 'click', disconnectKey);
  }

  api.onBack = onBack;
  api.openPanel = openPanel;
  api.closePanel = closePanel;
  api.isOpen = isOpen;
  api.resetContext = clearChat;
  api.refreshExcludeUi = refreshExcludeUi;
  api._test = {
    modeOf: modeOf, styleOf: styleOf, userContent: buildUserContent,
    onNative: onNative, kindLabel: kindLabel, WELCOME_CHIPS: WELCOME_CHIPS,
    normalizeMathText: normalizeMathText
  };
  try { if (root) root.__aiNative = onNative; } catch (e) {}
  init();
  return api;
});

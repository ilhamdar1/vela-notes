(function () {
  'use strict';

  var LS_NOTES = 'vela.notes.v1';
  var LS_NOTES_BAK = 'vela.notes.bak';
  var LS_NOTES_CORRUPT = 'vela.notes.corrupt';
  var LS_FOLDERS = 'vela.folders.v1';
  var LS_THEME = 'vela.theme';
  var MD = window.VelaMD;
  var EMPTY_PREVIEW = '<p class="muted">Belum ada isi catatan.</p>';
  var BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var $ = function (id) { return document.getElementById(id); };

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  /* ---------- HTML (editor/legacy) -> Markdown ---------- */
  function isBlock(node) {
    if (node.nodeType !== 1) return false;
    var t = node.tagName;
    if (t === 'UL' || t === 'OL' || t === 'PRE' || t === 'BLOCKQUOTE' || t === 'HR' || t === 'TABLE' ||
      t === 'DIV' || t === 'P' || t === 'SECTION' || t === 'ARTICLE' || /^H[1-6]$/.test(t)) return true;
    return !!(node.classList && (node.classList.contains('table-wrap') || node.classList.contains('check') ||
      node.classList.contains('checks') || node.classList.contains('math-display')));
  }

  function htmlToMd(root) {
    var out = [];

    function codeText(node) {
      var s = '';
      for (var c = node.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) s += c.nodeValue;
        else if (c.nodeType === 1) s += c.tagName === 'BR' ? '\n' : codeText(c);
      }
      return s;
    }

    function inlNode(c, skip) {
      if (c.nodeType === 3) return c.nodeValue.replace(/\u200b/g, '').replace(/\u00a0/g, ' ');
      if (c.nodeType !== 1) return '';
      if (skip && skip.indexOf(c) !== -1) return '';
      var t = c.tagName;
      if (t === 'BR') return '\n';
      if (c.classList.contains('ms')) return '';
      if (t === 'STRONG' || t === 'B') { var b = inl(c); return b.trim() ? '**' + b + '**' : b; }
      if (t === 'EM' || t === 'I') { var e = inl(c); return e.trim() ? '*' + e + '*' : e; }
      if (t === 'DEL' || t === 'S' || t === 'STRIKE') { var dh = inl(c); return dh.trim() ? '~~' + dh + '~~' : dh; }
      if (t === 'CODE') return '`' + c.textContent + '`';
      if (t === 'A') return '[' + inl(c) + '](' + (c.getAttribute('href') || '') + ')';
      if (t === 'IMG') return '![' + (c.getAttribute('alt') || '') + '](' + (c.getAttribute('src') || '') + ')';
      if (c.classList.contains('math')) return '$' + (c.getAttribute('data-tex') || '') + '$';
      if (c.classList.contains('wikilink')) return c.textContent;
      var inner = inl(c);
      var fw = c.style && c.style.fontWeight, fs = c.style && c.style.fontStyle;
      if (fs === 'italic') inner = inner.trim() ? '*' + inner + '*' : inner;
      if (fw === 'bold' || Number(fw) >= 600) inner = inner.trim() ? '**' + inner + '**' : inner;
      return inner;
    }

    function inlList(nodes, skip) {
      var s = '';
      for (var i = 0; i < nodes.length; i++) s += inlNode(nodes[i], skip);
      return s;
    }

    function inl(node, skip) {
      return inlList(node.childNodes, skip);
    }

    function cellText(c) {
      return inl(c).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim();
    }

    function tableMd(tb) {
      var rows = tb.rows;
      if (!rows || !rows.length) return '';
      var head = [], sep = [], body = [], i, j;
      for (i = 0; i < rows[0].cells.length; i++) {
        var hc = rows[0].cells[i];
        head.push(cellText(hc));
        var al = hc.getAttribute('data-align');
        if (!al) {
          var m = /text-align:\s*(left|center|right)/.exec(hc.getAttribute('style') || '');
          if (m) al = m[1];
        }
        sep.push(al === 'center' ? ':--:' : al === 'right' ? '--:' : '---');
      }
      for (i = 1; i < rows.length; i++) {
        var row = [];
        for (j = 0; j < head.length; j++) row.push(rows[i].cells[j] ? cellText(rows[i].cells[j]) : '');
        body.push('| ' + row.join(' | ') + ' |');
      }
      return ['| ' + head.join(' | ') + ' |', '| ' + sep.join(' | ') + ' |'].concat(body).join('\n');
    }

    function serializeList(el, indent) {
      var ordered = el.tagName === 'OL';
      var start = parseInt(el.getAttribute('start') || '1', 10) || 1;
      var idx = 0;
      for (var li = el.firstElementChild; li; li = li.nextElementSibling) {
        if (li.tagName !== 'LI') continue;
        var nested = [], k;
        for (k = li.firstElementChild; k; k = k.nextElementSibling) {
          if (k.tagName === 'UL' || k.tagName === 'OL') nested.push(k);
        }
        if (li.classList.contains('check')) {
          var tt = li.querySelector('.task-text') || li;
          var tx = inl(tt, nested).replace(/\s*\n\s*/g, ' ').trim();
          out.push(indent + '- [' + (li.classList.contains('done') ? 'x' : ' ') + '] ' + tx);
        } else {
          var txt = inl(li, nested).replace(/\s*\n\s*/g, ' ').trim();
          out.push(indent + (ordered ? (start + idx) + '. ' : '- ') + txt);
        }
        idx++;
        for (k = 0; k < nested.length; k++) serializeList(nested[k], indent + '  ');
      }
    }

    function block(el) {
      var t = el.tagName, cl = el.classList;
      if (t === 'UL' || t === 'OL') { serializeList(el, ''); return; }
      if (/^H[1-6]$/.test(t)) {
        var hs = inl(el).replace(/\s*\n\s*/g, ' ').trim();
        if (hs) out.push(new Array(Number(t.charAt(1)) + 1).join('#') + ' ' + hs);
        return;
      }
      if (t === 'HR') { out.push('---'); return; }
      if (t === 'PRE') {
        var lang = el.getAttribute('data-lang') || '';
        if (!lang) {
          var cd = el.querySelector('code');
          var cm = cd && /(?:^|\s)lang-([\w+#.-]+)/.exec(cd.className || '');
          if (cm && cm[1] !== 'text') lang = cm[1];
        }
        var code = codeText(el).replace(/\n$/, '');
        out.push('```' + lang + '\n' + code + '\n```');
        return;
      }
      if (t === 'BLOCKQUOTE') {
        var sub = htmlToMd(el);
        if (sub) out.push(sub.trim().split('\n').map(function (l) { return l ? '> ' + l : '>'; }).join('\n'));
        return;
      }
      if (cl.contains('table-wrap')) { var tb0 = el.querySelector('table'); if (tb0) { var tm0 = tableMd(tb0); if (tm0) out.push(tm0); } return; }
      if (t === 'TABLE') { var tm1 = tableMd(el); if (tm1) out.push(tm1); return; }
      if (cl.contains('math-display')) { out.push('$$\n' + (el.getAttribute('data-tex') || '') + '\n$$'); return; }
      if (cl.contains('check')) {
        var ct = inl(el).replace(/\s*\n\s*/g, ' ').trim();
        out.push('- [' + (cl.contains('done') ? 'x' : ' ') + '] ' + ct);
        return;
      }
      if (cl.contains('checks')) { walk(el, false); return; }
      if (cl.contains('img-fallback')) { var fb = inl(el).trim(); if (fb) out.push(fb); return; }
      // paragraph / plain div / legacy span etc.
      var txt = inl(el).replace(/[ \t]+\n/g, '\n').replace(/^\s+|\s+$/g, '');
      if (txt) out.push(txt);
    }

    function walk(parent, top) {
      var acc = [];
      function flush() {
        if (!acc.length) return;
        var s = inlList(acc).replace(/[ \t]+\n/g, '\n').replace(/^\s+|\s+$/g, '');
        acc.length = 0;
        if (s) out.push(s);
      }
      for (var c = parent.firstChild; c; c = c.nextSibling) {
        if (isBlock(c)) {
          flush();
          if (c.tagName === 'DIV' || c.tagName === 'SECTION' || c.tagName === 'ARTICLE' || c.tagName === 'P') {
            if (!c.classList.contains('check') && !c.classList.contains('checks') &&
              !c.classList.contains('math-display') && !c.classList.contains('table-wrap')) {
              var hasB = false;
              for (var k = c.firstElementChild; k; k = k.nextElementSibling) if (isBlock(k)) { hasB = true; break; }
              if (hasB) { walk(c, false); continue; }
            }
          }
          block(c);
        } else {
          acc.push(c);
        }
      }
      flush();
    }

    walk(root, true);
    return out.length ? out.join('\n\n').replace(/\n{3,}/g, '\n\n') + '\n' : '';
  }

  function nodeToMd(html) {
    var d = document.createElement('div');
    d.innerHTML = html;
    return htmlToMd(d);
  }

  /* ---------- storage ---------- */
  function parseNotesRaw(raw) {
    if (!raw || typeof raw !== 'string') return null;
    try {
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return null;
      return arr.filter(function (n) { return n && typeof n.id === 'string'; }).map(function (n) {
        var src;
        if (typeof n.source === 'string') src = n.source;
        else {
          var legacy = String(n.body || '');
          src = legacy && legacy.charAt(0) === '<' ? nodeToMd(legacy) : legacy;
        }
        return { id: n.id, title: String(n.title || ''), source: src, updatedAt: Number(n.updatedAt) || Date.now(), folder: typeof n.folder === 'string' ? n.folder : '' };
      });
    } catch (e) { return null; }
  }
  function loadNotes() {
    var raw = null, bakRaw = null;
    try { raw = localStorage.getItem(LS_NOTES); } catch (e) {}
    if (raw) {
      var parsed = parseNotesRaw(raw);
      if (parsed !== null) return parsed;
      try { localStorage.setItem(LS_NOTES_CORRUPT, raw); } catch (e) {}
    }
    try { bakRaw = localStorage.getItem(LS_NOTES_BAK); } catch (e) {}
    if (bakRaw) {
      var bak = parseNotesRaw(bakRaw);
      if (bak && bak.length) {
        try { localStorage.setItem(LS_NOTES, JSON.stringify(bak)); } catch (e) {}
        return bak;
      }
    }
    return [];
  }

  function loadFolders() {
    try {
      var arr = JSON.parse(localStorage.getItem(LS_FOLDERS) || '[]');
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (f) { return f && typeof f.name === 'string' && f.name.trim(); }).map(function (f) {
        return { name: f.name.trim(), open: f.open !== false };
      });
    } catch (e) { return []; }
  }
  function saveFolders() {
    try { localStorage.setItem(LS_FOLDERS, JSON.stringify(state.folders)); } catch (e) {}
  }

  var state = {
    notes: loadNotes(),
    folders: loadFolders(),
    currentId: null,
    view: 'edit',       // 'edit' | 'source' | 'preview'
    editView: 'edit',   // where preview returns to
    theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    suggestions: [],
    suggestDismiss: null,
    undo: null
  };

  function current() {
    for (var i = 0; i < state.notes.length; i++) if (state.notes[i].id === state.currentId) return state.notes[i];
    return null;
  }
  function sorted() {
    return state.notes.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; });
  }

  /* ---------- time formatting ---------- */
  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }
  function shortRel(ts) {
    var d = new Date(ts), now = new Date();
    if (sameDay(d, now)) {
      var m = Math.floor((now - d) / 60000);
      if (m < 1) return 'baru saja';
      if (m < 60) return m + 'm';
      return Math.floor(m / 60) + 'j';
    }
    var y = new Date(now); y.setDate(now.getDate() - 1);
    if (sameDay(d, y)) return 'Kemarin';
    return d.getDate() + ' ' + BULAN[d.getMonth()];
  }
  function longRel(ts) {
    var d = new Date(ts), now = new Date();
    var m = Math.floor((now - d) / 60000);
    if (m < 1) return 'baru saja';
    if (sameDay(d, now)) {
      if (m < 60) return m + ' menit lalu';
      return Math.floor(m / 60) + ' jam lalu';
    }
    var y = new Date(now); y.setDate(now.getDate() - 1);
    if (sameDay(d, y)) return 'kemarin';
    return d.getDate() + ' ' + BULAN[d.getMonth()] + (d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : '');
  }

  /* ---------- persistence ---------- */
  var saveTimer = null;
  var syncTimer = null;
  var bodyDirty = false;
  var lastBakAt = 0;
  var syncedSig = {};
  function flushBody() {
    if (!bodyDirty) return;
    bodyDirty = false;
    var n = current();
    if (!n) return;
    var el = $('bodyInput');
    var src = htmlToMd(el);
    n.source = src;
    n.updatedAt = Date.now();
    el.dataset.noteId = n.id;
    el.dataset.src = src;
  }
  function hasAndroidFolder() {
    try {
      if (!window.AndroidBridge || typeof window.AndroidBridge.notesFolderInfo !== 'function') return false;
      var info = JSON.parse(window.AndroidBridge.notesFolderInfo() || '{}');
      return !!info.set;
    } catch (e) { return false; }
  }
  function syncToAndroidFolder(notify) {
    try {
      if (!window.AndroidBridge || typeof window.AndroidBridge.syncNotesToFolder !== 'function') return;
      if (!hasAndroidFolder()) return;
      flushBody();
      if (notify) syncedSig = {};
      var payload = [];
      var nextSig = {};
      for (var i = 0; i < state.notes.length; i++) {
        var n = state.notes[i];
        var sig = n.updatedAt + '|' + n.title + '|' + (n.folder || '');
        var dirty = notify || syncedSig[n.id] !== sig;
        nextSig[n.id] = sig;
        payload.push({ id: n.id, title: n.title, folder: n.folder || '', dirty: dirty, source: dirty ? n.source : '' });
      }
      window.AndroidBridge.syncNotesToFolder(JSON.stringify(payload), !!notify);
      syncedSig = nextSig;
    } catch (e) {}
  }
  function queueFolderSync() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { syncToAndroidFolder(false); }, 1500);
  }
  function saveNow(forceBak) {
    clearTimeout(saveTimer);
    saveTimer = null;
    flushBody();
    try {
      var json = JSON.stringify(state.notes);
      localStorage.setItem(LS_NOTES, json);
      var now = Date.now();
      if (state.notes.length > 0 && (forceBak || now - lastBakAt > 10000)) {
        localStorage.setItem(LS_NOTES_BAK, json);
        lastBakAt = now;
      }
    } catch (e) {}
    queueFolderSync();
  }
  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 300);
  }

  /* ---------- theme ---------- */
  function applyTheme() {
    var dark = state.theme === 'dark';
    document.documentElement.dataset.theme = state.theme;
    try { localStorage.setItem(LS_THEME, state.theme); } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? '#1E1E1E' : '#F2F1EE';
    try {
      if (window.AndroidBridge && window.AndroidBridge.setBars) window.AndroidBridge.setBars(dark);
    } catch (e) {}
    $('optThemeLabel').textContent = dark ? 'Mode terang' : 'Mode gelap';
    $('optThemeIcon').textContent = dark ? 'light_mode' : 'dark_mode';
    $('themeSwitch').classList.toggle('on', dark);
  }

  /* ---------- rendering ---------- */
  function updateStatus() {
    var n = current();
    $('saveStatus').textContent = n ? ('Tersimpan \u2022 ' + longRel(n.updatedAt)) : '';
  }

  function syncEditorDom(n) {
    var el = $('bodyInput');
    if (el.dataset.noteId === n.id && el.dataset.src === n.source) return;
    var sc = el.scrollTop;
    el.innerHTML = n.source.trim() ? MD.render(MD.parse(n.source), { mode: 'editor' }) : '';
    el.dataset.noteId = n.id;
    el.dataset.src = n.source;
    el.scrollTop = sc;
  }

  function renderPreview(n) {
    var pv = $('preview');
    var sc = pv.scrollTop;
    var html = '';
    try { html = MD.render(MD.parse(n.source), { mode: 'preview', interactive: true }); } catch (e) { html = ''; }
    pv.innerHTML = html || EMPTY_PREVIEW;
    pv.scrollTop = sc;
  }

  function renderSuggest(n) {
    var b = $('suggest');
    var cands = [];
    state.suggestions = [];
    if (n && state.view !== 'preview') {
      if (state.undo && state.undo.id === n.id) {
        $('suggestMsg').textContent = 'Format diterapkan.';
        $('suggestApply').textContent = 'Urungkan';
        $('suggestApply').dataset.act = 'undo';
        $('suggestDismiss').textContent = 'Tutup';
        b.hidden = false;
        return;
      }
      if (state.suggestDismiss !== n.id + '|' + n.source) {
        try { cands = MD.suggest(n.source); } catch (e) { cands = []; }
      }
    }
    state.suggestions = cands;
    if (!cands.length) { b.hidden = true; return; }
    $('suggestMsg').textContent = cands.length + ' saran format otomatis. Sumber tidak diubah tanpa izin.';
    $('suggestApply').textContent = 'Terapkan';
    $('suggestApply').dataset.act = 'apply';
    $('suggestDismiss').textContent = 'Abaikan';
    b.hidden = false;
  }

  var sugTimer = null;
  function scheduleSuggest() {
    clearTimeout(sugTimer);
    sugTimer = setTimeout(function () { renderSuggest(current()); }, 700);
  }

  function renderEditor() {
    var n = current();
    $('empty').hidden = !!n;
    $('editor').hidden = !n;
    if (!n) { $('toolbar').hidden = true; $('suggest').hidden = true; return; }
    if ($('titleInput').value !== n.title) $('titleInput').value = n.title;
    var v = state.view;
    $('bodyInput').hidden = v !== 'edit';
    $('sourceInput').hidden = v !== 'source';
    $('preview').hidden = v !== 'preview';
    $('toolbar').hidden = v !== 'edit';
    if (v === 'edit') syncEditorDom(n);
    else if (v === 'source') { if ($('sourceInput').value !== n.source) $('sourceInput').value = n.source; }
    else renderPreview(n);
    renderSuggest(n);
    updateToolbar();
    updateStatus();
  }

  var plainCache = {};
  function plainOf(n) {
    var c = plainCache[n.id];
    if (c && c.src === n.source) return c.txt;
    var txt = '';
    try { txt = MD.plain(MD.parse(n.source)); } catch (e) { txt = n.source; }
    plainCache[n.id] = { src: n.source, txt: txt };
    return txt;
  }

  function makeNoteBtn(n, indented) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'note-item' + (indented ? ' in-folder' : '') + (n.id === state.currentId ? ' active' : '');
    var left = document.createElement('span'); left.className = 'left';
    var title = document.createElement('span'); title.className = 'note-title';
    title.textContent = n.title.trim() || 'Tanpa judul';
    left.append(title);
    var time = document.createElement('span'); time.className = 'note-time';
    time.textContent = shortRel(n.updatedAt);
    btn.append(left, time);
    btn.addEventListener('click', function () { selectNote(n.id); });
    return btn;
  }

  var pendingFolderParent = '';
  function parentOf(path) {
    var i = path.lastIndexOf('/');
    return i === -1 ? '' : path.slice(0, i);
  }
  function baseName(path) {
    var i = path.lastIndexOf('/');
    return i === -1 ? path : path.slice(i + 1);
  }
  function ensureFolderPath(path, openIt) {
    var parts = String(path || '').split('/').map(function (s) { return s.trim(); }).filter(Boolean);
    var cur = '', changed = false;
    parts.forEach(function (part) {
      cur = cur ? (cur + '/' + part) : part;
      var found = null;
      for (var i = 0; i < state.folders.length; i++) {
        if (state.folders[i].name.toLowerCase() === cur.toLowerCase()) { found = state.folders[i]; break; }
      }
      if (!found) {
        state.folders.push({ name: cur, open: openIt !== false });
        changed = true;
      } else if (openIt) {
        found.open = true;
      }
    });
    return changed;
  }
  function syncFoldersFromNotes() {
    var changed = false;
    state.notes.forEach(function (n) {
      if (n.folder && ensureFolderPath(n.folder, false)) changed = true;
    });
    if (changed) saveFolders();
  }

  function renderList() {
    var wrap = $('noteList');
    wrap.textContent = '';
    var q = $('searchInput').value.trim().toLowerCase();
    if (!q) syncFoldersFromNotes();
    var items = sorted().filter(function (n) {
      return !q || (n.title + '\n' + plainOf(n)).toLowerCase().indexOf(q) !== -1;
    });
    if (q) {
      if (!items.length) {
        var emptyQ = document.createElement('div');
        emptyQ.className = 'note-empty';
        emptyQ.textContent = 'Tidak ada catatan yang cocok.';
        wrap.appendChild(emptyQ);
      } else {
        items.forEach(function (n) { wrap.appendChild(makeNoteBtn(n, false)); });
      }
    } else {
      var folders = state.folders.slice().sort(function (a, b) {
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      });
      var hasAny = folders.length > 0 || items.length > 0;
      if (!hasAny) {
        var empty = document.createElement('div');
        empty.className = 'note-empty';
        empty.textContent = 'Belum ada catatan.';
        wrap.appendChild(empty);
      } else {
        function renderFolderNode(f) {
          var fwrap = document.createElement('div');
          fwrap.className = 'folder-wrap' + (f.open ? ' open' : '');
          var row = document.createElement('div');
          row.className = 'folder-row';
          var toggle = document.createElement('button');
          toggle.type = 'button';
          toggle.className = 'folder-btn';
          var chev = document.createElement('span');
          chev.className = 'ms folder-chev';
          chev.textContent = 'chevron_right';
          var fname = document.createElement('span');
          fname.className = 'folder-name';
          fname.textContent = baseName(f.name);
          toggle.append(chev, fname);
          toggle.addEventListener('click', function () {
            f.open = !f.open;
            saveFolders();
            fwrap.classList.toggle('open', f.open);
          });
          var acts = document.createElement('span');
          acts.className = 'folder-acts';
          var addNoteBtn = document.createElement('button');
          addNoteBtn.type = 'button';
          addNoteBtn.className = 'icon-btn sm';
          addNoteBtn.setAttribute('aria-label', 'Catatan baru di ' + f.name);
          addNoteBtn.innerHTML = '<span class="ms">add</span>';
          addNoteBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            f.open = true;
            saveFolders();
            newNote(f.name);
          });
          var addSubBtn = document.createElement('button');
          addSubBtn.type = 'button';
          addSubBtn.className = 'icon-btn sm';
          addSubBtn.setAttribute('aria-label', 'Subfolder baru di ' + f.name);
          addSubBtn.innerHTML = '<span class="ms">create_new_folder</span>';
          addSubBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            pendingFolderParent = f.name;
            var cr = $('folderCreateRow');
            cr.hidden = false;
            $('folderNameInput').placeholder = 'Subfolder di ' + baseName(f.name) + '...';
            $('folderNameInput').focus();
          });
          var delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'icon-btn sm';
          delBtn.setAttribute('aria-label', 'Hapus folder ' + f.name);
          delBtn.innerHTML = '<span class="ms">delete_outline</span>';
          delBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            var par = parentOf(f.name);
            var prefix = f.name + '/';
            state.notes.forEach(function (n) {
              if (n.folder === f.name) n.folder = par;
              else if (n.folder && n.folder.indexOf(prefix) === 0) {
                var rest = n.folder.slice(prefix.length);
                n.folder = par ? (par + '/' + rest) : rest;
              }
            });
            state.folders = state.folders.filter(function (x) { return x.name !== f.name; }).map(function (x) {
              if (x.name.indexOf(prefix) === 0) {
                var rest = x.name.slice(prefix.length);
                return { name: par ? (par + '/' + rest) : rest, open: x.open };
              }
              return x;
            });
            saveFolders();
            saveNow();
            renderList();
            toast('Folder dihapus');
          });
          acts.append(addNoteBtn, addSubBtn, delBtn);
          row.append(toggle, acts);
          fwrap.appendChild(row);
          var subFolders = folders.filter(function (sub) { return parentOf(sub.name) === f.name; });
          var children = items.filter(function (n) { return n.folder === f.name; });
          if (subFolders.length || children.length) {
            var col = document.createElement('div');
            col.className = 'folder-collapse';
            var inner = document.createElement('div');
            inner.className = 'folder-collapse-inner';
            var box = document.createElement('div');
            box.className = 'folder-children';
            subFolders.forEach(function (sub) { box.appendChild(renderFolderNode(sub)); });
            children.forEach(function (n) { box.appendChild(makeNoteBtn(n, true)); });
            inner.appendChild(box);
            col.appendChild(inner);
            fwrap.appendChild(col);
          }
          return fwrap;
        }
        folders.filter(function (f) { return !parentOf(f.name); }).forEach(function (f) {
          wrap.appendChild(renderFolderNode(f));
        });
        items.filter(function (n) { return !n.folder; }).forEach(function (n) {
          wrap.appendChild(makeNoteBtn(n, false));
        });
      }
    }
    var count = state.notes.length;
    $('noteCount').textContent = count + ' catatan tersimpan';
  }

  function render() {
    renderEditor();
    renderList();
  }

  /* ---------- actions ---------- */
  function discardBlank() {
    flushBody();
    var n = current();
    if (n && !n.title.trim() && !n.source.trim()) {
      delete plainCache[n.id];
      state.notes = state.notes.filter(function (x) { return x.id !== n.id; });
      return true;
    }
    return false;
  }

  function resetNoteView() {
    state.view = 'edit';
    state.editView = 'edit';
    state.undo = null;
    state.suggestDismiss = null;
  }

  function selectNote(id) {
    var removed = discardBlank();
    resetTypingStyle();
    state.currentId = id;
    resetNoteView();
    if (removed) saveNow(true);
    closeDrawer();
    render();
  }

  function newNote(folderName) {
    discardBlank();
    if (window.VelaAI && window.VelaAI.resetContext) window.VelaAI.resetContext();
    resetTypingStyle();
    var n = { id: uid(), title: '', source: '', updatedAt: Date.now(), folder: typeof folderName === 'string' ? folderName : '' };
    state.notes.unshift(n);
    state.currentId = n.id;
    resetNoteView();
    saveNow(true);
    closeDrawer();
    closeSheet();
    render();
    $('titleInput').focus();
  }

  function deleteCurrent() {
    var n = current();
    if (!n) return;
    delete plainCache[n.id];
    state.notes = state.notes.filter(function (x) { return x.id !== n.id; });
    var next = sorted()[0];
    state.currentId = next ? next.id : null;
    resetNoteView();
    saveNow(true);
    closeSheet();
    render();
    toast('Catatan dihapus');
  }

  function onTitleInput() {
    var n = current();
    if (!n) return;
    n.title = $('titleInput').value;
    n.updatedAt = Date.now();
    queueSave();
    updateStatus();
  }

  function onBodyInput() {
    var n = current();
    if (!n) return;
    bodyDirty = true;
    n.updatedAt = Date.now();
    state.undo = null;
    queueSave();
    updateStatus();
    scheduleSuggest();
  }

  function onSourceInput() {
    var n = current();
    if (!n) return;
    n.source = $('sourceInput').value;
    n.updatedAt = Date.now();
    state.undo = null;
    queueSave();
    updateStatus();
    scheduleSuggest();
  }

  // 1-based line of the idx-th task item in freshly serialized source (DOM data-task-line can be stale after edits above).
  function taskLineOf(src, idx) {
    var lines = String(src).split('\n'), k = 0;
    for (var i = 0; i < lines.length; i++) {
      if (/^\s*[-*+]\s+\[[ xX]\]\s+/.test(lines[i])) {
        if (k === idx) return i + 1;
        k++;
      }
    }
    return -1;
  }

  function toggleTaskLine(line) {
    flushBody();
    var n = current();
    if (!n || !(line > 0)) return;
    var next = MD.toggleTask(n.source, line);
    if (typeof next !== 'string' || next === n.source) return;
    n.source = next;
    n.updatedAt = Date.now();
    state.undo = null;
    if (state.view === 'edit') $('bodyInput').dataset.src = '';
    saveNow();
    renderEditor();
    if (state.view === 'edit') scheduleSuggest();
  }

  function exec(cmd, arg) {
    $('bodyInput').focus();
    try { document.execCommand(cmd, false, arg); } catch (e) {}
    onBodyInput();
    updateToolbar();
  }

  function blockTag() {
    try { return String(document.queryCommandValue('formatBlock') || '').toLowerCase(); } catch (e) { return ''; }
  }

  function cmdState(cmd) {
    try { return document.queryCommandState(cmd); } catch (e) { return false; }
  }

  function updateToolbar() {
    var el = $('bodyInput');
    if (!el || $('toolbar').hidden) return;
    var sel = window.getSelection();
    var focused = document.activeElement === el;
    var inBody = focused && !!(sel && sel.anchorNode && el.contains(sel.anchorNode));
    var node = inBody ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
    var block = inBody ? blockTag() : '';
    var on = {
      bold: inBody && cmdState('bold'),
      italic: inBody && cmdState('italic'),
      h: block === 'h2',
      ul: inBody && cmdState('insertUnorderedList'),
      ol: inBody && cmdState('insertOrderedList'),
      task: !!(node && node.closest('li.check')),
      link: !!(node && node.closest('a')),
      code: block === 'pre' || !!(node && node.closest('pre'))
    };
    Array.prototype.forEach.call($('toolbar').querySelectorAll('button[data-fmt]'), function (b) {
      var active = !!on[b.dataset.fmt];
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  // Pending typing styles survive innerHTML swaps in WebView, so clear them on note switch.
  function resetTypingStyle() {
    var el = $('bodyInput');
    el.focus();
    var sel = window.getSelection();
    if (sel && sel.rangeCount) {
      var r = sel.getRangeAt(0);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    try { document.execCommand('removeFormat', false, null); } catch (e) {}
    el.blur();
  }

  function applyFormat(kind) {
    if (kind === 'bold') return exec('bold');
    if (kind === 'italic') return exec('italic');
    if (kind === 'ul') return exec('insertUnorderedList');
    if (kind === 'ol') return exec('insertOrderedList');
    if (kind === 'h') return exec('formatBlock', blockTag() === 'h2' ? 'div' : 'h2');
    if (kind === 'code') return exec('formatBlock', blockTag() === 'pre' ? 'div' : 'pre');
    if (kind === 'link') {
      var sel = window.getSelection();
      if (!sel || sel.isCollapsed) return exec('insertHTML', '<a href="https://">tautan</a>');
      return exec('createLink', 'https://');
    }
    if (kind === 'task') {
      exec('insertHTML', '<ul class="task-list"><li class="check"><span class="ms" contenteditable="false">check_box_outline_blank</span><span class="task-text">\u200b</span></li></ul>');
    }
  }

  /* ---------- suggestions ---------- */
  function applySuggest() {
    flushBody();
    var n = current();
    if (!n) return;
    var prev = n.source;
    var next = prev;
    try { next = MD.applySuggestions(prev, state.suggestions || []); } catch (e) { next = prev; }
    if (next === prev) { toast('Tidak ada perubahan'); return; }
    state.undo = { id: n.id, source: prev };
    n.source = next;
    n.updatedAt = Date.now();
    if (state.view === 'edit') $('bodyInput').dataset.src = '';
    saveNow();
    renderEditor();
    renderList();
    toast('Format diterapkan');
  }

  function undoFormat() {
    var n = current();
    if (!n || !state.undo || state.undo.id !== n.id) return;
    n.source = state.undo.source;
    n.updatedAt = Date.now();
    state.undo = null;
    if (state.view === 'edit') $('bodyInput').dataset.src = '';
    saveNow();
    renderEditor();
    renderList();
    toast('Perubahan dibatalkan');
  }

  /* ---------- preview interactions ---------- */
  function openExternal(href) {
    if (!/^(https?:|mailto:|tel:)/i.test(href)) return;
    try {
      if (window.AndroidBridge && window.AndroidBridge.openUrl) { window.AndroidBridge.openUrl(href); return; }
    } catch (e) {}
    window.open(href, '_blank');
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  function copyCode(btn) {
    var blk = btn.closest('.code-block');
    var codeEl = blk && blk.querySelector('pre code');
    var text = codeEl ? codeEl.textContent : '';
    function done(ok) {
      if (!ok) { toast('Gagal menyalin'); return; }
      btn.textContent = 'Disalin';
      toast('Kode disalin');
      setTimeout(function () { if (btn.isConnected) btn.textContent = 'Salin'; }, 1500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(legacyCopy(text)); });
    } else done(legacyCopy(text));
  }

  function onPreviewClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var box = t.closest('.task-box');
    if (box) { toggleTaskLine(Number(box.dataset.taskLine)); return; }
    var copy = t.closest('[data-code-copy]');
    if (copy) { copyCode(copy); return; }
    var tg = t.closest('[data-code-toggle]');
    if (tg) {
      var blk = tg.closest('.code-block');
      if (!blk) return;
      var col = blk.classList.toggle('collapsed');
      tg.setAttribute('aria-expanded', col ? 'false' : 'true');
      tg.textContent = col ? 'Perluas' : 'Ringkas';
      return;
    }
    var a = t.closest('a[href]');
    if (a) { e.preventDefault(); openExternal(a.getAttribute('href') || ''); }
  }

  /* ---------- drawer / sheet ---------- */
  function drawerOpen() { return $('drawer').classList.contains('open'); }
  function sheetOpen() { return $('sheet').classList.contains('open'); }

  function openDrawer() {
    closeSheet();
    $('searchInput').value = '';
    renderList();
    $('scrim').classList.add('show');
    $('drawer').classList.add('open');
    document.body.classList.add('drawer-open');
  }
  function closeDrawer() {
    $('scrim').classList.remove('show');
    $('drawer').classList.remove('open');
    document.body.classList.remove('drawer-open');
  }
  function refreshStorageLabel() {
    var el = $('optStorageLabel');
    if (!el) return;
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.notesFolderInfo === 'function') {
        var info = JSON.parse(window.AndroidBridge.notesFolderInfo() || '{}');
        el.textContent = info.set ? ('Folder: ' + (info.label || 'Terpilih')) : 'Folder penyimpanan: Internal';
        return;
      }
    } catch (e) {}
    el.textContent = 'Folder penyimpanan: Internal';
  }
  function openSheet() {
    closeDrawer();
    var n = current();
    $('optPreview').hidden = !n;
    $('optPreviewLabel').textContent = state.view === 'preview' ? 'Kembali ke editor' : 'Pratinjau';
    $('optPreview').querySelector('.ms').textContent = state.view === 'preview' ? 'edit' : 'visibility';
    $('optSource').hidden = !n;
    $('optSourceLabel').textContent = state.view === 'source' ? 'Kembali ke editor' : 'Sumber Markdown';
    $('optSourceIcon').textContent = state.view === 'source' ? 'edit_note' : 'code';
    $('optMoveFolder').hidden = !n;
    $('optMoveFolderLabel').textContent = n && n.folder ? ('Folder: ' + n.folder) : 'Pindah ke folder';
    $('folderPicker').hidden = true;
    refreshStorageLabel();
    $('optDelete').hidden = !n;
    $('sheetScrim').classList.add('show');
    $('sheet').classList.add('open');
  }
  function closeSheet() {
    $('sheetScrim').classList.remove('show');
    $('sheet').classList.remove('open');
  }

  var toastTimer = null;
  function toast(msg) {
    $('toastMsg').textContent = msg;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $('toast').hidden = true; }, 1800);
  }

  function createFolder(rawName) {
    var clean = String(rawName || '').replace(/^\/+|\/+$/g, '').trim();
    if (!clean) return;
    var full = pendingFolderParent ? (pendingFolderParent + '/' + clean) : clean;
    ensureFolderPath(full, true);
    saveFolders();
    pendingFolderParent = '';
    $('folderNameInput').value = '';
    $('folderNameInput').placeholder = 'Nama folder...';
    $('folderCreateRow').hidden = true;
    renderList();
  }
  function renderFolderPicker() {
    var box = $('folderPicker'), n = current();
    box.textContent = '';
    if (!n) return;
    var rootBtn = document.createElement('button');
    rootBtn.type = 'button';
    rootBtn.className = 'folder-pick-chip' + (!n.folder ? ' active' : '');
    rootBtn.textContent = 'Tanpa folder';
    rootBtn.addEventListener('click', function () {
      n.folder = '';
      saveNow();
      renderList();
      closeSheet();
      toast('Dipindah ke luar folder');
    });
    box.appendChild(rootBtn);
    state.folders.slice().sort(function (a, b) {
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    }).forEach(function (f) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'folder-pick-chip' + (n.folder === f.name ? ' active' : '');
      b.textContent = f.name;
      b.addEventListener('click', function () {
        n.folder = f.name;
        f.open = true;
        saveFolders();
        saveNow();
        renderList();
        closeSheet();
        toast('Dipindah ke ' + f.name);
      });
      box.appendChild(b);
    });
  }

  /* ---------- wiring ---------- */
  $('btnMenu').addEventListener('click', openDrawer);
  $('btnCloseDrawer').addEventListener('click', closeDrawer);
  $('scrim').addEventListener('click', closeDrawer);
  $('btnNew').addEventListener('click', function () { newNote(''); });
  $('btnNewFolder').addEventListener('click', function () {
    pendingFolderParent = '';
    $('folderNameInput').placeholder = 'Nama folder...';
    var row = $('folderCreateRow');
    row.hidden = !row.hidden;
    if (!row.hidden) $('folderNameInput').focus();
  });
  $('btnFolderOk').addEventListener('click', function () { createFolder($('folderNameInput').value); });
  $('btnFolderCancel').addEventListener('click', function () {
    pendingFolderParent = '';
    $('folderNameInput').value = '';
    $('folderNameInput').placeholder = 'Nama folder...';
    $('folderCreateRow').hidden = true;
  });
  $('folderNameInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); createFolder($('folderNameInput').value); }
    else if (e.key === 'Escape') { $('folderNameInput').value = ''; $('folderCreateRow').hidden = true; }
  });
  $('btnCollapseAll').addEventListener('click', function () {
    var anyOpen = state.folders.some(function (f) { return f.open; });
    var nextOpen = !anyOpen;
    state.folders.forEach(function (f) { f.open = nextOpen; });
    saveFolders();
    var wraps = $('noteList').querySelectorAll('.folder-wrap');
    for (var i = 0; i < wraps.length; i++) wraps[i].classList.toggle('open', nextOpen);
  });
  $('btnStart').addEventListener('click', function () { newNote(''); });
  $('optMoveFolder').addEventListener('click', function () {
    var p = $('folderPicker');
    p.hidden = !p.hidden;
    if (!p.hidden) renderFolderPicker();
  });
  var searchTimer = null;
  $('searchInput').addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderList, 120);
  });
  $('btnMore').addEventListener('click', openSheet);
  $('btnSettings').addEventListener('click', openSheet);
  $('sheetScrim').addEventListener('click', closeSheet);
  $('titleInput').addEventListener('input', onTitleInput);
  $('bodyInput').addEventListener('input', onBodyInput);
  $('sourceInput').addEventListener('input', onSourceInput);
  $('preview').addEventListener('click', onPreviewClick);
  $('titleInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (state.view === 'source') $('sourceInput').focus();
      else if (state.view === 'edit') $('bodyInput').focus();
    }
  });
  $('optPreview').addEventListener('click', function () {
    flushBody();
    if (!current()) return;
    if (state.view === 'preview') state.view = state.editView;
    else { state.editView = state.view; state.view = 'preview'; }
    closeSheet();
    renderEditor();
  });
  $('optSource').addEventListener('click', function () {
    flushBody();
    if (!current()) return;
    if (state.view === 'source') state.view = 'edit';
    else {
      if (state.view === 'preview') state.editView = 'source';
      else state.editView = 'source';
      state.view = 'source';
    }
    closeSheet();
    renderEditor();
    if (state.view === 'source') $('sourceInput').focus();
  });
  $('optTheme').addEventListener('click', function () {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    closeSheet();
    toast(state.theme === 'dark' ? 'Mode gelap aktif' : 'Mode terang aktif');
  });
  $('optStorage').addEventListener('click', function () {
    if (window.AndroidBridge && typeof window.AndroidBridge.pickNotesFolder === 'function') {
      closeSheet();
      window.AndroidBridge.pickNotesFolder();
    } else {
      toast('Hanya tersedia di aplikasi Android');
    }
  });
  window.__onFolderPicked = function (label) {
    refreshStorageLabel();
    toast('Menyimpan catatan ke ' + (label || 'folder') + '...');
    syncToAndroidFolder(true);
  };
  window.__onNotesSynced = function (res) {
    if (res && res.ok) toast(res.count + ' catatan tersimpan ke folder');
    else toast('Gagal menyimpan ke folder');
  };
  $('optDelete').addEventListener('click', deleteCurrent);
  $('suggestApply').addEventListener('click', function () {
    if (this.dataset.act === 'undo') undoFormat();
    else applySuggest();
  });
  $('suggestDismiss').addEventListener('click', function () {
    var n = current();
    if (state.undo) { state.undo = null; $('suggest').hidden = true; return; }
    if (n) state.suggestDismiss = n.id + '|' + n.source;
    $('suggest').hidden = true;
  });
  $('toolbar').addEventListener('mousedown', function (e) {
    if (e.target.closest('button[data-fmt]')) e.preventDefault();
  });
  $('toolbar').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-fmt]');
    if (b) applyFormat(b.dataset.fmt);
  });
  document.addEventListener('selectionchange', updateToolbar);
  $('bodyInput').addEventListener('keyup', updateToolbar);
  $('bodyInput').addEventListener('mouseup', updateToolbar);
  $('titleInput').addEventListener('focus', updateToolbar);
  $('bodyInput').addEventListener('change', onBodyInput);
  $('bodyInput').addEventListener('click', function (e) {
    var ms = e.target.closest && e.target.closest('.ms');
    if (!ms) return;
    var chk = ms.closest('li.check');
    if (!chk) return;
    e.preventDefault();
    var all = $('bodyInput').querySelectorAll('li.check');
    var idx = Array.prototype.indexOf.call(all, chk);
    flushBody();
    var n = current();
    if (n) toggleTaskLine(taskLineOf(n.source, idx));
  });

  /* ---------- swipe drawer ---------- */
  (function () {
    var sw = null;
    function canScrollX(node) {
      while (node && node !== document.body) {
        if (node.nodeType === 1) {
          var cl = node.classList;
          if (cl && (cl.contains('table-wrap') || cl.contains('math-display') || cl.contains('code-pre') || cl.contains('toolbar'))) {
            if (node.scrollWidth > node.clientWidth + 4) return true;
          }
        }
        node = node.parentNode;
      }
      return false;
    }
    document.addEventListener('touchstart', function (e) {
      if (!e.touches || e.touches.length !== 1) { sw = null; return; }
      if (sheetOpen() || document.body.classList.contains('ai-open')) { sw = null; return; }
      var t = e.touches[0];
      var open = drawerOpen();
      if (!open && canScrollX(e.target)) { sw = null; return; }
      sw = { x: t.clientX, y: t.clientY, open: open, done: false, ts: Date.now() };
    }, { passive: true });
    function checkSwipe(t) {
      if (!sw || sw.done || !t) return;
      var dx = t.clientX - sw.x;
      var dy = t.clientY - sw.y;
      if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; }
      if (!sw.open) {
        var minDx = sw.x <= 40 ? 40 : 60;
        if (dx >= minDx && dx > Math.abs(dy) * 1.4) {
          sw.done = true;
          openDrawer();
        }
      } else {
        if (dx <= -50 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          sw.done = true;
          closeDrawer();
        }
      }
    }
    document.addEventListener('touchmove', function (e) {
      if (e.touches && e.touches.length === 1) checkSwipe(e.touches[0]);
    }, { passive: true });
    document.addEventListener('touchend', function (e) {
      if (e.changedTouches && e.changedTouches.length) checkSwipe(e.changedTouches[0]);
      sw = null;
    }, { passive: true });
    document.addEventListener('touchcancel', function () { sw = null; }, { passive: true });
  })();

  /* hardware back (MainActivity calls this before finishing) */
  window.__onBack = function () {
    if (window.VelaAI && window.VelaAI.onBack && window.VelaAI.onBack()) return true;
    if (sheetOpen()) { closeSheet(); return true; }
    if (drawerOpen()) { closeDrawer(); return true; }
    if (current() && state.view === 'preview') { state.view = state.editView; renderEditor(); return true; }
    if (current() && state.view === 'source') { state.view = 'edit'; renderEditor(); return true; }
    return false;
  };

  function flush() { if (bodyDirty || saveTimer) saveNow(true); }
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', function () { if (document.hidden) flush(); });

  window.VelaApp = {
    state: state, current: current, sorted: sorted, saveNow: saveNow, saveFolders: saveFolders, ensureFolderPath: ensureFolderPath,
    flushBody: flushBody, render: render,
    renderEditor: renderEditor, renderList: renderList, selectNote: selectNote, newNote: newNote,
    toast: toast, closeSheet: closeSheet, closeDrawer: closeDrawer, openSheet: openSheet,
    uid: uid, plainOf: plainOf, sheetOpen: sheetOpen, drawerOpen: drawerOpen
  };

  applyTheme();
  var first = sorted()[0];
  if (first) state.currentId = first.id;
  render();
  setInterval(function () { if (current()) updateStatus(); }, 30000);
})();

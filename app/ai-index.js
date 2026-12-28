/* Vela Notes AI — vault index, search and note-graph helpers. Pure logic, no DOM. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.VelaAI = root.VelaAI || {};
    for (var k in api) if (Object.prototype.hasOwnProperty.call(api, k)) root.VelaAI[k] = api[k];
  }
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var TOKEN_RE = /[0-9a-zA-Z\u00C0-\u024F\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]+/g;
  var STOP = {};
  ('yang dan di ke dari untuk pada dengan dalam adalah ini itu atau juga akan sudah telah tidak bukan sebagai oleh karena jika maka agar supaya bisa dapat harus lebih sangat para kami kita saya aku kamu anda mereka dia ia nya pun lah kah ' +
    'the a an and or of to in on for with is are was were be been being this that these those it its as at by from but not no if then than so can could should would will just about into over under again further once here there when where why how all any both each few more most other some such only own same too very ' +
    's t don now i we you he she they them his her their our your my me us who whom which what').split(' ').forEach(function (w) { if (w) STOP[w] = true; });
  var NOISE = {};
  ('catatan note notes cari carikan tentang mengenai tolong bantu rapihin rapikan ringkas ringkasan terakhir hubungan hubungkan analisis seluruh semua vault apa saja dong ya punya milik').split(' ').forEach(function (w) { if (w) NOISE[w] = true; });

  function normTitle(t) { return String(t == null ? '' : t).trim().toLowerCase().replace(/\s+/g, ' '); }
  function normTag(t) { return String(t == null ? '' : t).trim().replace(/^#+/, '').toLowerCase(); }
  function r2(n) { return Math.round(n * 100) / 100; }
  function tokenize(s) {
    var out = [], m;
    TOKEN_RE.lastIndex = 0;
    var str = String(s == null ? '' : s).toLowerCase();
    while ((m = TOKEN_RE.exec(str))) {
      var t = m[0];
      if (t.length >= 2) out.push(t);
    }
    return out;
  }
  function stripCode(src) {
    return String(src == null ? '' : src)
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/~~~[\s\S]*?~~~/g, ' ')
      .replace(/`[^`\n]*`/g, ' ')
      .replace(/\$\$[\s\S]*?\$\$/g, ' ');
  }
  function extractTags(source) {
    var out = [], seen = {}, m;
    // shortcut: ASCII tag chars only; non-ASCII tags are not matched, acceptable for the flat vault.
    var re = /(^|[\s(])#([A-Za-z0-9_][A-Za-z0-9_\/-]*)/g;
    var s = stripCode(source);
    while ((m = re.exec(s))) {
      var t = normTag(m[2]);
      if (!t || /^\d+$/.test(t)) continue;
      if (!seen[t]) { seen[t] = true; out.push(t); }
    }
    return out;
  }
  function extractLinks(source) {
    var out = [], seen = {}, m;
    var re = /\[\[([^\[\]\n|]+?)(?:\|[^\[\]\n]+)?\]\]/g;
    var s = stripCode(source);
    while ((m = re.exec(s))) {
      var t = m[1].trim().replace(/#.*$/, '').trim();
      if (!t) continue;
      var k = t.toLowerCase();
      if (!seen[k]) { seen[k] = true; out.push(t); }
    }
    return out;
  }
  function extractHeadings(source) {
    var out = [], lines = stripCode(source).split('\n'), fence = false;
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (/^\s*(```|~~~)/.test(l)) { fence = !fence; continue; }
      if (fence) continue;
      var m = /^(#{1,4})\s+(.+?)\s*#*$/.exec(l);
      if (m) out.push({ level: m[1].length, text: m[2].trim() });
    }
    return out;
  }
  function defaultPlain(n) {
    return String(n.source || '')
      .replace(/```[\s\S]*?```/g, function (b) { return ' ' + b.replace(/```[^\n]*\n?/g, ' ') + ' '; })
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, function (_, a, b) { return b || a; })
      .replace(/[#>*_`~|]/g, ' ');
  }

  function createIndex(opts) {
    opts = opts || {};
    var plainOf = opts.plainOf || defaultPlain;
    var docs = {};
    var docCount = 0;
    var excl = {};
    var df = {};
    var dfDirty = true;
    var lastSynced = 0;

    function buildDoc(n) {
      var source = String(n.source == null ? '' : n.source);
      var title = String(n.title == null ? '' : n.title);
      var folder = String(n.folder == null ? '' : n.folder);
      var plain = '';
      try { plain = String(plainOf(n) || ''); } catch (e) { plain = defaultPlain(n); }
      var tags = extractTags(source);
      var links = extractLinks(source);
      var headings = extractHeadings(source);
      var bodyTokens = tokenize(plain + ' ' + tags.join(' '));
      var titleTokens = tokenize(title);
      var tf = {}, titleTf = {}, tagSet = {}, termSet = {}, termSetSize = 0, i;
      for (i = 0; i < bodyTokens.length; i++) {
        var tok = bodyTokens[i];
        tf[tok] = (tf[tok] || 0) + 1;
        if (!STOP[tok] && tok.length >= 3 && !termSet[tok]) { termSet[tok] = 1; termSetSize++; }
      }
      for (i = 0; i < titleTokens.length; i++) titleTf[titleTokens[i]] = (titleTf[titleTokens[i]] || 0) + 1;
      for (i = 0; i < tags.length; i++) tagSet[tags[i]] = true;
      var words = bodyTokens.length;
      return {
        id: n.id, title: title, source: source, folder: folder, updatedAt: Number(n.updatedAt) || 0,
        plain: plain, plainLower: plain.toLowerCase(),
        searchText: (title + ' ' + tags.join(' ') + ' ' + plain).toLowerCase(),
        tags: tags, tagSet: tagSet, links: links, headings: headings,
        tf: tf, titleTf: titleTf, termSet: termSet, termSetSize: termSetSize, words: words, chars: source.length
      };
    }

    /* Rebuilds only notes whose title/source changed, vanished or became excluded. */
    function sync(notes, excludedIds) {
      var nextEx = {}, changed = 0, seen = {};
      (excludedIds || []).forEach(function (id) { nextEx[id] = true; });
      excl = nextEx;
      (notes || []).forEach(function (n) {
        if (!n || typeof n.id !== 'string') return;
        seen[n.id] = true;
        if (excl[n.id]) {
          if (docs[n.id]) { delete docs[n.id]; changed++; dfDirty = true; }
          return;
        }
        var src = String(n.source == null ? '' : n.source);
        var title = String(n.title == null ? '' : n.title);
        var folder = String(n.folder == null ? '' : n.folder);
        var cur = docs[n.id];
        if (cur && cur.source === src && cur.title === title && cur.folder === folder) { cur.updatedAt = Number(n.updatedAt) || cur.updatedAt; return; }
        docs[n.id] = buildDoc(n);
        changed++; dfDirty = true;
      });
      Object.keys(docs).forEach(function (id) {
        if (!seen[id]) { delete docs[id]; changed++; dfDirty = true; }
      });
      docCount = Object.keys(docs).length;
      lastSynced = Date.now();
      return changed;
    }

    function refreshDf() {
      if (!dfDirty) return;
      df = {};
      Object.keys(docs).forEach(function (id) {
        var tf = docs[id].tf;
        for (var t in tf) if (Object.prototype.hasOwnProperty.call(tf, t)) df[t] = (df[t] || 0) + 1;
      });
      dfDirty = false;
    }
    function idf(term) {
      refreshDf();
      var N = docCount || 1;
      var n = df[term] || 0;
      return Math.log(1 + (N - n + 0.5) / (n + 0.5));
    }
    function count() { return docCount; }
    function has(id) { return !!docs[id]; }

    function termList(doc) {
      var out = [];
      for (var t in doc.tf) if (Object.prototype.hasOwnProperty.call(doc.tf, t)) out.push(t);
      return out;
    }

    function filterQueryTokens(q) {
      var raw = tokenize(q);
      var out = [], seen = {};
      for (var i = 0; i < raw.length; i++) {
        var t = raw[i];
        if (STOP[t] || NOISE[t]) continue;
        if (!seen[t]) { seen[t] = true; out.push(t); }
      }
      if (!out.length) {
        for (var j = 0; j < raw.length; j++) if (!seen[raw[j]]) { seen[raw[j]] = true; out.push(raw[j]); }
      }
      return out;
    }

    function scoreDoc(doc, qTokens, phrase) {
      var score = 0, matched = [], terms = null;
      refreshDf();
      for (var i = 0; i < qTokens.length; i++) {
        var q = qTokens[i], w = idf(q), hit = false;
        if (doc.tf[q]) { score += (1 + Math.log(doc.tf[q])) * w; matched.push(q); hit = true; }
        if (doc.titleTf[q]) { score += (1 + Math.log(doc.titleTf[q])) * w * 1.8; if (!hit) { matched.push(q); hit = true; } }
        if (doc.tagSet[q]) { score += w * 2.4; if (!hit) { matched.push(q); hit = true; } }
        if (!hit && q.length >= 4) {
          if (!terms) terms = termList(doc);
          for (var k = 0; k < terms.length; k++) {
            if (terms[k] !== q && terms[k].indexOf(q) === 0) {
              score += w * 0.45; matched.push(terms[k]); break;
            }
          }
        }
      }
      if (phrase && phrase.length >= 3 && doc.searchText.indexOf(phrase) !== -1) {
        score += 2.5 * Math.max(1, phrase.split(/\s+/).length);
      }
      return { score: score, matched: matched };
    }

    function excerpt(id, terms, maxChars) {
      var doc = docs[id];
      if (!doc) return '';
      maxChars = maxChars || 260;
      var text = doc.plain.replace(/\s+/g, ' ').trim();
      if (!text) text = doc.source.replace(/\s+/g, ' ').trim();
      if (!text) return '(catatan kosong)';
      if (!terms || !terms.length) return text.length > maxChars ? text.slice(0, maxChars).replace(/\s+\S*$/, '') + '\u2026' : text;
      var lower = text.toLowerCase(), best = -1, bestCount = 0;
      for (var i = 0; i < terms.length; i++) {
        var idx = lower.indexOf(terms[i]);
        if (idx === -1) continue;
        var start = Math.max(0, idx - 70);
        var end = Math.min(text.length, start + maxChars);
        var win = lower.slice(start, end), c = 0;
        for (var j = 0; j < terms.length; j++) if (win.indexOf(terms[j]) !== -1) c++;
        if (c > bestCount) { bestCount = c; best = start; }
      }
      if (best === -1) return text.length > maxChars ? text.slice(0, maxChars).replace(/\s+\S*$/, '') + '\u2026' : text;
      if (best > 0) {
        var sp = text.indexOf(' ', best);
        best = sp !== -1 && sp - best < 20 ? sp + 1 : best;
      }
      var out = text.slice(best, best + maxChars);
      if (best > 0) out = '\u2026' + out.replace(/^\S*\s/, '');
      if (best + maxChars < text.length) out = out.replace(/\s+\S*$/, '') + '\u2026';
      return out;
    }

    function search(query, options) {
      options = options || {};
      var limit = Math.min(Math.max(Number(options.limit) || 8, 1), 25);
      var tag = options.tag ? normTag(options.tag) : '';
      var phrase = String(query == null ? '' : query).trim().toLowerCase().replace(/\s+/g, ' ');
      var qTokens = filterQueryTokens(query);
      var out = [];
      Object.keys(docs).forEach(function (id) {
        var doc = docs[id];
        if (tag && !doc.tagSet[tag]) return;
        if (!qTokens.length) {
          out.push({ id: id, title: doc.title.trim() || 'Tanpa judul', score: 0, tags: doc.tags, folder: doc.folder, updatedAt: doc.updatedAt, snippet: excerpt(id, [], 200) });
          return;
        }
        var r = scoreDoc(doc, qTokens, phrase);
        if (r.score <= 0) return;
        out.push({ id: id, title: doc.title.trim() || 'Tanpa judul', score: r2(r.score), tags: doc.tags, folder: doc.folder, updatedAt: doc.updatedAt, snippet: excerpt(id, r.matched, 280) });
      });
      out.sort(function (a, b) { return b.score - a.score || b.updatedAt - a.updatedAt; });
      return out.slice(0, limit);
    }

    function resolve(titleOrId) {
      if (!titleOrId) return null;
      if (docs[titleOrId]) return docs[titleOrId];
      var nt = normTitle(titleOrId);
      var ids = Object.keys(docs);
      for (var i = 0; i < ids.length; i++) if (normTitle(docs[ids[i]].title) === nt) return docs[ids[i]];
      return null;
    }

    function backlinks(id) {
      var doc = docs[id];
      if (!doc) return [];
      var nt = normTitle(doc.title);
      if (!nt) return [];
      var out = [];
      Object.keys(docs).forEach(function (oid) {
        if (oid === id) return;
        var o = docs[oid];
        for (var i = 0; i < o.links.length; i++) {
          if (normTitle(o.links[i]) === nt) { out.push({ id: oid, title: o.title.trim() || 'Tanpa judul', updatedAt: o.updatedAt }); return; }
        }
      });
      out.sort(function (a, b) { return b.updatedAt - a.updatedAt; });
      return out;
    }

    function sharedTerms(a, b, max) {
      var out = [], scores = {};
      refreshDf();
      for (var t in a.tf) {
        if (!Object.prototype.hasOwnProperty.call(a.tf, t)) continue;
        if (!b.tf[t]) continue;
        if (STOP[t] || t.length < 3 || /^\d+$/.test(t)) continue;
        scores[t] = idf(t);
        out.push(t);
      }
      out.sort(function (x, y) { return scores[y] - scores[x]; });
      return out.slice(0, max || 6);
    }

    function jaccard(a, b) {
      var A = a.termSet, B = b.termSet, n = 0;
      if (!a.termSetSize && !b.termSetSize) return 0;
      if (a.termSetSize <= b.termSetSize) {
        for (var k in A) if (Object.prototype.hasOwnProperty.call(A, k) && B[k]) n++;
      } else {
        for (var k2 in B) if (Object.prototype.hasOwnProperty.call(B, k2) && A[k2]) n++;
      }
      var u = a.termSetSize + b.termSetSize - n;
      return u ? n / u : 0;
    }

    function linked(a, b) {
      var nb = normTitle(b.title), na = normTitle(a.title);
      for (var i = 0; i < a.links.length; i++) if (normTitle(a.links[i]) === nb) return true;
      for (var j = 0; j < b.links.length; j++) if (normTitle(b.links[j]) === na) return true;
      return false;
    }

    function related(id, limit) {
      var doc = docs[id];
      if (!doc) return [];
      var out = [];
      Object.keys(docs).forEach(function (oid) {
        if (oid === id) return;
        var o = docs[oid], reason = [], score = 0;
        var st = [];
        for (var i = 0; i < doc.tags.length; i++) if (o.tagSet[doc.tags[i]]) st.push(doc.tags[i]);
        if (st.length) { score += st.length * 3; reason.push('tag sama: ' + st.map(function (t) { return '#' + t; }).join(', ')); }
        var terms = sharedTerms(doc, o, 6);
        if (terms.length) {
          for (var k = 0; k < terms.length; k++) score += Math.min(2, idf(terms[k]));
          reason.push('istilah sama: ' + terms.slice(0, 4).join(', '));
        }
        if (linked(doc, o)) { score += 4; reason.push('saling tertaut'); }
        if (score > 0) out.push({ id: oid, title: o.title.trim() || 'Tanpa judul', score: r2(score), reason: reason.join('; '), sharedTags: st, sharedTerms: terms, updatedAt: o.updatedAt });
      });
      out.sort(function (a, b) { return b.score - a.score; });
      return out.slice(0, limit || 6);
    }

    function duplicates(threshold) {
      threshold = Number(threshold) || 0.55;
      var ids = Object.keys(docs), out = [];
      for (var i = 0; i < ids.length; i++) {
        for (var j = i + 1; j < ids.length; j++) {
          var a = docs[ids[i]], b = docs[ids[j]];
          var sim = jaccard(a, b);
          var sameTitle = !!normTitle(a.title) && normTitle(a.title) === normTitle(b.title);
          if (sameTitle && sim < 0.86) sim = Math.max(sim, 0.7);
          if (sim >= threshold) {
            out.push({
              a: { id: a.id, title: a.title.trim() || 'Tanpa judul' }, b: { id: b.id, title: b.title.trim() || 'Tanpa judul' },
              similarity: r2(sim), sameTitle: sameTitle, sharedTerms: sharedTerms(a, b, 5)
            });
          }
        }
      }
      out.sort(function (x, y) { return y.similarity - x.similarity; });
      return out.slice(0, 10);
    }

    function topics(limit) {
      var N = Object.keys(docs).length, groups = [], seenSets = {};
      function key(ids) { return ids.slice().sort().join(','); }
      var tagMap = {}, termMap = {};
      Object.keys(docs).forEach(function (id) {
        var d = docs[id];
        d.tags.forEach(function (t) { (tagMap[t] = tagMap[t] || []).push(id); });
        var terms = termList(d), used = {};
        for (var i = 0; i < terms.length; i++) {
          var t = terms[i];
          if (STOP[t] || t.length < 4 || /^\d+$/.test(t) || used[t]) continue;
          used[t] = true;
          (termMap[t] = termMap[t] || []).push(id);
        }
      });
      function push(label, kind, ids) {
        if (ids.length < 2) return;
        var k = key(ids);
        if (seenSets[k]) return;
        seenSets[k] = true;
        groups.push({ label: label, kind: kind, noteIds: ids.slice().sort(), count: ids.length });
      }
      Object.keys(tagMap).forEach(function (t) { push('#' + t, 'tag', tagMap[t]); });
      Object.keys(termMap).forEach(function (t) { if (termMap[t].length >= 2 && termMap[t].length < N) push(t, 'term', termMap[t]); });
      groups.sort(function (a, b) { return b.count - a.count || (a.kind === 'tag' ? -1 : 1); });
      return groups.slice(0, limit || 8).map(function (g) {
        return { label: g.label, kind: g.kind, count: g.count, notes: g.noteIds.map(function (id) { return { id: id, title: docs[id].title.trim() || 'Tanpa judul' }; }) };
      });
    }

    function connections(limit, minSim) {
      minSim = typeof minSim === 'number' ? minSim : 0.14;
      var ids = Object.keys(docs), out = [];
      for (var i = 0; i < ids.length; i++) {
        for (var j = i + 1; j < ids.length; j++) {
          var a = docs[ids[i]], b = docs[ids[j]];
          if (linked(a, b)) continue;
          var terms = sharedTerms(a, b, 6);
          var sharedTags = a.tags.filter(function (t) { return b.tagSet[t]; });
          if (terms.length < 2 && !sharedTags.length) continue;
          var sim = jaccard(a, b);
          var score = sim + terms.length * 0.05 + sharedTags.length * 0.08;
          if (sim < minSim && !sharedTags.length) continue;
          if (sim > 0.8) continue;
          out.push({
            from: { id: a.id, title: a.title.trim() || 'Tanpa judul' }, to: { id: b.id, title: b.title.trim() || 'Tanpa judul' },
            score: r2(score), similarity: r2(sim), sharedTerms: terms, sharedTags: sharedTags
          });
        }
      }
      out.sort(function (x, y) { return y.score - x.score; });
      return out.slice(0, limit || 8);
    }

    function gaps() {
      var ids = Object.keys(docs);
      var orphans = [], untagged = [], sparse = [], unresolved = [], tagUse = {};
      var byTitle = {}, hasBacklink = {};
      ids.forEach(function (id) {
        var nt = normTitle(docs[id].title);
        if (nt && !byTitle[nt]) byTitle[nt] = docs[id];
      });
      ids.forEach(function (id) {
        var d = docs[id];
        d.links.forEach(function (l) {
          var target = docs[l] || byTitle[normTitle(l)];
          if (target && target.id !== id) hasBacklink[target.id] = true;
        });
      });
      ids.forEach(function (id) {
        var d = docs[id];
        if (!d.links.length && !hasBacklink[id]) orphans.push({ id: id, title: d.title.trim() || 'Tanpa judul' });
        if (!d.tags.length) untagged.push({ id: id, title: d.title.trim() || 'Tanpa judul' });
        if (d.words < 25) sparse.push({ id: id, title: d.title.trim() || 'Tanpa judul', words: d.words });
        d.tags.forEach(function (t) { tagUse[t] = (tagUse[t] || 0) + 1; });
        d.links.forEach(function (l) {
          var target = docs[l] || byTitle[normTitle(l)];
          if (!target) unresolved.push({ from: { id: id, title: d.title.trim() || 'Tanpa judul' }, target: l });
        });
      });
      var singleTag = Object.keys(tagUse).filter(function (t) { return tagUse[t] === 1; }).map(function (t) { return '#' + t; });
      return {
        totalNotes: ids.length, orphans: orphans, untagged: untagged, sparse: sparse,
        unresolvedLinks: unresolved.slice(0, 20), singletonTags: singleTag,
        counts: { orphans: orphans.length, untagged: untagged.length, sparse: sparse.length, unresolvedLinks: unresolved.length, singletonTags: singleTag.length }
      };
    }

    function recent(limit) {
      return Object.keys(docs).map(function (id) { return docs[id]; })
        .sort(function (a, b) { return b.updatedAt - a.updatedAt; })
        .slice(0, limit || 5)
        .map(function (d) { return { id: d.id, title: d.title.trim() || 'Tanpa judul', updatedAt: d.updatedAt, tags: d.tags, folder: d.folder, excerpt: excerpt(d.id, [], 180) }; });
    }

    function byTag(tag) {
      var t = normTag(tag);
      if (!t) return [];
      return Object.keys(docs).filter(function (id) { return docs[id].tagSet[t]; })
        .map(function (id) { var d = docs[id]; return { id: id, title: d.title.trim() || 'Tanpa judul', updatedAt: d.updatedAt, tags: d.tags, folder: d.folder, excerpt: excerpt(id, [], 160) }; })
        .sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    }

    function normFolder(v) {
      return String(v == null ? '' : v).trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
    }

    function byFolder(path) {
      var want = normFolder(path).toLowerCase();
      return Object.keys(docs).filter(function (id) { return normFolder(docs[id].folder).toLowerCase() === want; })
        .map(function (id) { var d = docs[id]; return { id: id, title: d.title.trim() || 'Tanpa judul', updatedAt: d.updatedAt, tags: d.tags, folder: d.folder, excerpt: excerpt(id, [], 160) }; })
        .sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    }

    function summary(id) {
      var d = docs[id];
      if (!d) return null;
      var text = d.plain.replace(/\r/g, '');
      var parts = text.replace(/\n+/g, ' ').replace(/([.!?])\s+/g, '$1\u0001').split('\u0001');
      var sentences = parts.map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 25; });
      var lines = d.source.split('\n'), bullets = [], tasks = [];
      for (var i = 0; i < lines.length; i++) {
        var l = lines[i].trim();
        var tm = /^[-*+]\s+\[([ xX])\]\s+(.+)$/.exec(l);
        if (tm) { tasks.push({ done: tm[1].toLowerCase() === 'x', text: tm[2] }); continue; }
        var bm = /^[-*+]\s+(.+)$/.exec(l);
        if (bm) bullets.push(bm[1]);
      }
      return {
        id: d.id, title: d.title.trim() || 'Tanpa judul', tags: d.tags, folder: d.folder, links: d.links, words: d.words, chars: d.chars,
        headings: d.headings, bullets: bullets.slice(0, 40), tasks: tasks.slice(0, 30),
        keySentences: sentences.slice(0, 14), excerpt: excerpt(d.id, [], 500)
      };
    }

    return {
      sync: sync, search: search, get: function (id) { return docs[id] || null; }, has: has, count: count,
      resolve: resolve, backlinks: backlinks, related: related, duplicates: duplicates, topics: topics,
      connections: connections, gaps: gaps, recent: recent, byTag: byTag, byFolder: byFolder, normFolder: normFolder, excerpt: excerpt, summary: summary,
      stats: function () {
        var words = 0, tags = {}, links = 0, ids = Object.keys(docs);
        ids.forEach(function (id) { words += docs[id].words; docs[id].tags.forEach(function (t) { tags[t] = 1; }); links += docs[id].links.length; });
        return { notes: ids.length, words: words, tags: Object.keys(tags).length, links: links, excluded: Object.keys(excl).length, lastSynced: lastSynced };
      },
      docCount: function () { return Object.keys(docs).length; }
    };
  }

  return { createIndex: createIndex, tokenize: tokenize, extractTags: extractTags, extractLinks: extractLinks, extractHeadings: extractHeadings, normTitle: normTitle, normTag: normTag, STOP: STOP };
});

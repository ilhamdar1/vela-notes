/* Vela Markdown engine: parse(source) -> AST, render(ast, opts) -> HTML.
   Pure/no DOM; used by editor, preview and search. */
(function (root) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(u, image) {
    var s = String(u || '').trim();
    if (/^(https?:|mailto:|tel:)/i.test(s)) return s;
    if (image && /^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(s)) return s;
    return '';
  }
  function repeat(s, n) { var r = ''; while (n-- > 0) r += s; return r; }

  /* ================= inline parser ================= */
  function parseInline(src) {
    src = String(src == null ? '' : src);
    var out = [], buf = '', i = 0, n = src.length;
    function flush() { if (buf) { out.push({ type: 'text', text: buf }); buf = ''; } }
    function push(t) { flush(); out.push(t); }
    function findUnescaped(needle, from) {
      var p = from;
      while (p < n) {
        var k = src.indexOf(needle, p);
        if (k < 0) return -1;
        if (k > 0 && src.charAt(k - 1) === '\\') { p = k + 1; continue; }
        return k;
      }
      return -1;
    }
    function parseLinkBracket(at, image) {
      // at points to '['
      var depth = 0, j = at;
      for (; j < n; j++) {
        var ch = src.charAt(j);
        if (ch === '\\') { j++; continue; }
        if (ch === '[') depth++;
        else if (ch === ']') { depth--; if (depth === 0) break; }
      }
      if (j >= n || src.charAt(j + 1) !== '(') return null;
      var k = j + 2, pd = 1;
      for (; k < n; k++) {
        var c2 = src.charAt(k);
        if (c2 === '\\') { k++; continue; }
        if (c2 === '(') pd++;
        else if (c2 === ')') { pd--; if (pd === 0) break; }
      }
      if (k >= n) return null;
      var label = src.slice(at + 1, j);
      var dest = src.slice(j + 2, k).trim();
      var url = dest, title = '';
      if (dest.charAt(0) === '<') {
        var gt = dest.indexOf('>');
        if (gt > 0) { url = dest.slice(1, gt); title = dest.slice(gt + 1).trim(); }
      } else {
        var sp = dest.search(/\s/);
        if (sp >= 0) { url = dest.slice(0, sp); title = dest.slice(sp + 1).trim(); }
      }
      title = title.replace(/^["']|["']$/g, '');
      return { end: k + 1, label: label, url: url, title: title };
    }

    while (i < n) {
      var c = src.charAt(i);
      // backslash escape
      if (c === '\\' && i + 1 < n && /[\\`*_{}\[\]()#+\-.!~$|>]/.test(src.charAt(i + 1))) {
        buf += src.charAt(i + 1); i += 2; continue;
      }
      // inline code
      if (c === '`') {
        var ticks = 0; while (src.charAt(i + ticks) === '`') ticks++;
        var run = repeat('`', ticks);
        var close = src.indexOf(run, i + ticks);
        if (close >= 0) {
          var code = src.slice(i + ticks, close);
          if (/^ .* $/.test(code) && /\S/.test(code)) code = code.slice(1, -1);
          push({ type: 'code', text: code });
          i = close + ticks; continue;
        }
        buf += run; i += ticks; continue;
      }
      // image
      if (c === '!' && src.charAt(i + 1) === '[') {
        var img = parseLinkBracket(i + 1, true);
        if (img) {
          push({ type: 'image', url: img.url, title: img.title, children: parseInline(img.label) });
          i = img.end; continue;
        }
        buf += '!'; i++; continue;
      }
      // wikilink / link
      if (c === '[') {
        if (src.charAt(i + 1) === '[') {
          var wend = src.indexOf(']]', i + 2);
          if (wend > i + 2 && src.slice(i + 2, wend).indexOf('\n') < 0) {
            push({ type: 'wikilink', text: src.slice(i + 2, wend) });
            i = wend + 2; continue;
          }
        }
        var lk = parseLinkBracket(i, false);
        if (lk) {
          push({ type: 'link', url: lk.url, title: lk.title, children: parseInline(lk.label) });
          i = lk.end; continue;
        }
        buf += '['; i++; continue;
      }
      // math
      if (c === '$') {
        if (src.substr(i, 2) === '$$') {
          var de = src.indexOf('$$', i + 2);
          if (de > i + 2) {
            push({ type: 'math', tex: src.slice(i + 2, de).trim(), display: true });
            i = de + 2; continue;
          }
        }
        if (i + 1 < n && !/\s/.test(src.charAt(i + 1))) {
          var me = -1, p = i + 1;
          while (p < n) {
            var mc = src.charAt(p);
            if (mc === '\\') { p += 2; continue; }
            if (mc === '\n') break;
            if (mc === '$') {
              if (!/\s/.test(src.charAt(p - 1)) && !/[0-9]/.test(src.charAt(p + 1) || '')) { me = p; break; }
            }
            p++;
          }
          if (me > i + 1) {
            push({ type: 'math', tex: src.slice(i + 1, me), display: false });
            i = me + 1; continue;
          }
        }
        buf += '$'; i++; continue;
      }
      // strikethrough
      if (c === '~' && src.charAt(i + 1) === '~') {
        var se = findUnescaped('~~', i + 2);
        if (se > i + 2) {
          push({ type: 'del', children: parseInline(src.slice(i + 2, se)) });
          i = se + 2; continue;
        }
      }
      // strong+em, strong, em
      if (c === '*' || c === '_') {
        var prevCh = i > 0 ? src.charAt(i - 1) : '';
        var wordBoundary = c === '*' || !/[A-Za-z0-9]/.test(prevCh);
        var triple = src.substr(i, 3) === c + c + c;
        var dbl = src.substr(i, 2) === c + c;
        if (triple && wordBoundary) {
          var tEnd = findUnescaped(c + c + c, i + 3);
          if (tEnd > i + 3) {
            push({ type: 'strong', children: [{ type: 'em', children: parseInline(src.slice(i + 3, tEnd)) }] });
            i = tEnd + 3; continue;
          }
        }
        if (dbl && wordBoundary && i + 2 < n && !/\s/.test(src.charAt(i + 2))) {
          var dEnd = findUnescaped(c + c, i + 2);
          if (dEnd > i + 2 && !/\s/.test(src.charAt(dEnd - 1))) {
            if (c === '*' || !/[A-Za-z0-9]/.test(src.charAt(dEnd + 2) || '')) {
              push({ type: 'strong', children: parseInline(src.slice(i + 2, dEnd)) });
              i = dEnd + 2; continue;
            }
          }
        }
        if (wordBoundary && i + 1 < n && !/\s/.test(src.charAt(i + 1))) {
          var eEnd = -1, q = i + 1;
          while (q < n) {
            if (src.charAt(q) === '\\') { q += 2; continue; }
            if (src.charAt(q) === c && !/\s/.test(src.charAt(q - 1))) {
              if (c === '_' && /[A-Za-z0-9]/.test(src.charAt(q + 1) || '')) { q++; continue; }
              eEnd = q; break;
            }
            if (src.charAt(q) === '\n' && q > i + 1) { /* allow emph across soft break */ }
            q++;
          }
          if (eEnd > i + 1) {
            push({ type: 'em', children: parseInline(src.slice(i + 1, eEnd)) });
            i = eEnd + 1; continue;
          }
        }
        buf += c; i++; continue;
      }
      // autolink <https://...>
      if (c === '<') {
        var am = /^<((?:https?:\/\/|mailto:)[^>\s]+)>/.exec(src.slice(i));
        if (am) {
          push({ type: 'link', url: am[1], title: '', children: [{ type: 'text', text: am[1] }] });
          i += am[0].length; continue;
        }
      }
      // bare url
      if ((c === 'h' || c === 'w') && (i === 0 || /[\s(]/.test(src.charAt(i - 1)))) {
        var bm = /^(https?:\/\/[^\s<>]+)/.exec(src.slice(i));
        if (bm) {
          var raw = bm[1].replace(/[.,;:!?]+$/, '');
          push({ type: 'link', url: raw, title: '', children: [{ type: 'text', text: raw }] });
          i += raw.length; continue;
        }
      }
      if (c === '\n') { push({ type: 'br' }); i++; continue; }
      buf += c; i++;
    }
    flush();
    // merge adjacent text tokens
    var merged = [];
    for (var k = 0; k < out.length; k++) {
      if (out[k].type === 'text' && merged.length && merged[merged.length - 1].type === 'text') {
        merged[merged.length - 1].text += out[k].text;
      } else merged.push(out[k]);
    }
    return merged;
  }

  /* ================= block parser ================= */
  var RE_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)/;
  var RE_HEADING = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
  var RE_HR = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
  var RE_QUOTE = /^ {0,3}> ?(.*)$/;
  var RE_ITEM = /^([ \t]*)([-+*]|\d{1,9}[.)])(?:([ \t]+)(.*)|[ \t]*)$/;

  function isBlank(l) { return !/\S/.test(l); }
  function indentWidth(ws) { return String(ws || '').replace(/\t/g, '    ').length; }
  function indentOf(line) { var m = /^[ \t]*/.exec(line); return indentWidth(m ? m[0] : ''); }

  function matchItem(line) {
    if (RE_HR.test(line)) return null;
    var m = RE_ITEM.exec(line);
    if (!m) return null;
    var marker = m[2];
    var ordered = /\d/.test(marker.charAt(0));
    var content = m[4] == null ? '' : m[4];
    var checked = null;
    if (!ordered) {
      var tm = /^\[([ xX])\](?:[ \t]+(.*)|[ \t]*)$/.exec(content);
      if (tm) { checked = tm[1].toLowerCase() === 'x'; content = tm[2] == null ? '' : tm[2]; }
    }
    return {
      indent: indentWidth(m[1]), ordered: ordered, start: ordered ? parseInt(marker, 10) : 1,
      content: content, checked: checked
    };
  }

  function splitTableRow(line) {
    var t = String(line).trim();
    if (t.charAt(0) === '|') t = t.slice(1);
    if (t.length && t.charAt(t.length - 1) === '|') {
      var bs = 0, p = t.length - 2;
      while (p >= 0 && t.charAt(p) === '\\') { bs++; p--; }
      if (bs % 2 === 0) t = t.slice(0, -1);
    }
    var cells = [], cur = '';
    for (var i = 0; i < t.length; i++) {
      var c = t.charAt(i);
      if (c === '\\' && t.charAt(i + 1) === '|') { cur += '|'; i++; continue; }
      if (c === '|') { cells.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    cells.push(cur.trim());
    return cells;
  }
  function isTableDelim(line) {
    if (!line || line.indexOf('-') < 0 || line.indexOf('|') < 0) return false;
    var cells = splitTableRow(line);
    if (!cells.length) return false;
    for (var i = 0; i < cells.length; i++) if (!/^:?-{1,}:?$/.test(cells[i])) return false;
    return true;
  }
  function isTableStart(lines, i, end) {
    if (i + 1 >= end) return false;
    if (lines[i].indexOf('|') < 0) return false;
    if (isBlank(lines[i])) return false;
    return isTableDelim(lines[i + 1]);
  }
  function isBlockStart(lines, i, end, inParagraph) {
    var l = lines[i];
    if (isBlank(l)) return true;
    if (RE_FENCE.test(l)) return true;
    if (/^ {0,3}\$\$/.test(l)) return true;
    if (RE_HEADING.test(l)) return true;
    if (RE_HR.test(l)) return true;
    if (RE_QUOTE.test(l)) return true;
    if (matchItem(l)) return true;
    if (isTableStart(lines, i, end)) return true;
    return false;
  }

  function parseBlocks(lines, start, end, depth, lineNos) {
    var blocks = [];
    if (depth > 24) {
      var raw = lines.slice(start, end).join('\n').trim();
      if (raw) blocks.push({ type: 'paragraph', inline: [{ type: 'text', text: raw }] });
      return { type: 'doc', children: blocks };
    }
    var i = start;
    while (i < end) {
      var line = lines[i];
      if (isBlank(line)) { i++; continue; }
      var no = lineNos ? lineNos[i] : (i + 1);
      var m;
      // fenced code
      if ((m = RE_FENCE.exec(line))) {
        var fence = m[1], fchar = fence.charAt(0), flen = fence.length;
        var lang = String(m[2] || '').toLowerCase().replace(/[^a-z0-9+#.-]/g, '');
        var buf = [], closed = false, j = i + 1;
        var reClose = new RegExp('^' + (fchar === '`' ? '`' : '~') + '{' + flen + ',}[ \\t]*$');
        for (; j < end; j++) {
          var cl = lines[j].replace(/^ {0,3}/, '');
          if (reClose.test(cl)) { closed = true; break; }
          buf.push(lines[j]);
        }
        blocks.push({ type: 'code', lang: lang, code: buf.join('\n'), closed: closed, line: no });
        i = closed ? j + 1 : end;
        continue;
      }
      // block math
      if (/^ {0,3}\$\$/.test(line)) {
        var trimmed = line.trim();
        var tex = '', nextLine = i + 1;
        if (trimmed.length > 4 && trimmed.slice(2).indexOf('$$') !== -1) {
          tex = trimmed.slice(2, trimmed.lastIndexOf('$$')).trim();
        } else {
          var mbuf = [], rest = trimmed.slice(2);
          if (rest.trim()) mbuf.push(rest);
          var mclosed = false;
          for (var mi = i + 1; mi < end; mi++) {
            var mt = lines[mi].trim();
            if (mt.length >= 2 && /\$\$$/.test(mt)) {
              var before = mt.slice(0, mt.lastIndexOf('$$')).trim();
              if (before) mbuf.push(before);
              nextLine = mi + 1; mclosed = true; break;
            }
            mbuf.push(lines[mi]);
          }
          if (!mclosed) nextLine = end;
          tex = mbuf.join('\n').trim();
        }
        blocks.push({ type: 'math', tex: tex, display: true, line: no });
        i = nextLine;
        continue;
      }
      // heading
      if ((m = RE_HEADING.exec(line))) {
        var htext = m[2].replace(/[ \t]+#+[ \t]*$/, '').trim();
        blocks.push({ type: 'heading', level: m[1].length, inline: parseInline(htext), line: no });
        i++; continue;
      }
      // horizontal rule
      if (RE_HR.test(line)) { blocks.push({ type: 'hr', line: no }); i++; continue; }
      // blockquote
      if (RE_QUOTE.test(line)) {
        var qLines = [], qNos = [];
        while (i < end && (m = RE_QUOTE.exec(lines[i]))) {
          qLines.push(m[1]); qNos.push(lineNos ? lineNos[i] : i + 1); i++;
        }
        var qDoc = parseBlocks(qLines, 0, qLines.length, depth + 1, qNos);
        blocks.push({ type: 'blockquote', children: qDoc.children, line: no });
        continue;
      }
      // table
      if (isTableStart(lines, i, end)) {
        var headerCells = splitTableRow(line);
        var delimCells = splitTableRow(lines[i + 1]);
        var colCount = headerCells.length;
        if (colCount < 1) { i++; continue; }
        var align = [];
        for (var a = 0; a < colCount; a++) {
          var dc = delimCells[a] || '';
          var left = dc.charAt(0) === ':', right = dc.charAt(dc.length - 1) === ':';
          align.push(left && right ? 'center' : right ? 'right' : left ? 'left' : '');
        }
        var header = [];
        for (var h = 0; h < colCount; h++) header.push(parseInline(headerCells[h] || ''));
        var rows = [];
        var r = i + 2;
        while (r < end) {
          var rl = lines[r];
          if (isBlank(rl) || rl.indexOf('|') < 0) break;
          if (RE_FENCE.test(rl) || RE_HEADING.test(rl) || RE_HR.test(rl) || RE_QUOTE.test(rl)) break;
          if (matchItem(rl)) break;
          if (isTableDelim(rl)) { r++; continue; }
          var rc = splitTableRow(rl), row = [];
          for (var cIdx = 0; cIdx < colCount; cIdx++) row.push(parseInline(rc[cIdx] || ''));
          rows.push(row); r++;
        }
        blocks.push({ type: 'table', align: align, header: header, rows: rows, line: no });
        i = r; continue;
      }
      // list
      if (matchItem(line)) {
        var lr = parseList(lines, i, end, lineNos, depth);
        if (lr) { blocks.push(lr.node); i = lr.next; continue; }
      }
      // paragraph
      var pLines = [], pi = i;
      while (pi < end && !isBlank(lines[pi]) && !isBlockStart(lines, pi, end, true)) { pLines.push(lines[pi]); pi++; }
      if (pi === i) { pLines.push(lines[i]); pi = i + 1; }
      blocks.push({ type: 'paragraph', inline: parseInline(pLines.join('\n')), line: no });
      i = pi;
    }
    return { type: 'doc', children: blocks };
  }

  function parseList(lines, i, end, lineNos, depth) {
    var first = matchItem(lines[i]);
    if (!first) return null;
    var listLine = lineNos ? lineNos[i] : i + 1;
    var ordered = first.ordered, start = first.start, items = [];
    var guard = 0;
    while (i < end && guard++ < 50000) {
      var m = matchItem(lines[i]);
      if (!m || m.ordered !== ordered || m.indent !== first.indent) break;
      var itemNo = lineNos ? lineNos[i] : i + 1;
      var text = m.content;
      var childLines = [], childNos = [];
      i++;
      while (i < end) {
        var ln = lines[i];
        if (isBlank(ln)) {
          var j = i;
          while (j < end && isBlank(lines[j])) j++;
          if (j < end) {
            var jm = matchItem(lines[j]);
            var jInd = jm ? jm.indent : indentOf(lines[j]);
            if (jInd > first.indent) {
              childLines.push(''); childNos.push(lineNos ? lineNos[i] : i + 1);
              i++; continue;
            }
          }
          break;
        }
        var cm = matchItem(ln);
        if (cm) {
          if (cm.indent > first.indent) {
            childLines.push(ln); childNos.push(lineNos ? lineNos[i] : i + 1); i++; continue;
          }
          break;
        }
        var ind = indentOf(ln);
        if (ind > first.indent) {
          childLines.push(ln); childNos.push(lineNos ? lineNos[i] : i + 1); i++; continue;
        }
        if (isBlockStart(lines, i, end, false)) break;
        text += '\n' + ln.trim();
        i++;
      }
      var minIndent = Infinity;
      for (var k = 0; k < childLines.length; k++) {
        if (!isBlank(childLines[k])) minIndent = Math.min(minIndent, indentOf(childLines[k]));
      }
      if (!isFinite(minIndent)) minIndent = 0;
      var dedented = childLines.map(function (l) {
        if (isBlank(l)) return '';
        var strip = Math.min(minIndent, indentOf(l));
        return l.replace(/\t/g, '    ').slice(strip);
      });
      var children = [];
      if (text.trim()) children.push({ type: 'paragraph', inline: parseInline(text) });
      if (dedented.length) {
        var sub = parseBlocks(dedented, 0, dedented.length, depth + 1, childNos);
        children = children.concat(sub.children);
      }
      items.push({ type: 'listItem', checked: m.checked, line: itemNo, children: children });
    }
    return {
      node: { type: 'list', ordered: ordered, start: start, items: items, line: listLine },
      next: i
    };
  }

  function parse(src) {
    var lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
    var nos = [];
    for (var k = 0; k < lines.length; k++) nos.push(k + 1);
    return parseBlocks(lines, 0, lines.length, 0, nos);
  }

  /* ================= math ================= */
  var SYMBOLS = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
    theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π',
    rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
    times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
    approx: '≈', equiv: '≡', sim: '∼', propto: '∝', infty: '∞', to: '→', rightarrow: '→', leftarrow: '←',
    Rightarrow: '⇒', Leftarrow: '⇐', leftrightarrow: '↔', Leftrightarrow: '⇔', in: '∈', notin: '∉',
    subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩', forall: '∀', exists: '∃',
    partial: '∂', nabla: '∇', degree: '°', ldots: '…', dots: '…', cdots: '⋯', angle: '∠',
    perp: '⊥', parallel: '∥', therefore: '∴', because: '∵', emptyset: '∅', varnothing: '∅',
    langle: '⟨', rangle: '⟩', lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋', quad: '\u2003', qquad: '\u2003\u2003',
    sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', ln: 'ln', exp: 'exp', max: 'max', min: 'min', lim: 'lim'
  };
  var BIG_OPS = { sum: '∑', prod: '∏', int: '∫', oint: '∮', bigcup: '⋃', bigcap: '⋂' };

  function texToHTML(tex, display, depth) {
    var s = String(tex == null ? '' : tex);
    depth = depth || 0;
    if (depth > 16) return esc(s);
    var i = 0, n = s.length, out = '';
    function readRawArg() {
      while (i < n && /\s/.test(s.charAt(i))) i++;
      if (i >= n) return '';
      if (s.charAt(i) === '{') {
        var d = 1, start = ++i;
        while (i < n && d > 0) {
          var ch = s.charAt(i);
          if (ch === '\\' && i + 1 < n) { i += 2; continue; }
          if (ch === '{') d++;
          else if (ch === '}') d--;
          if (d > 0) i++;
        }
        var raw = s.slice(start, i);
        if (i < n) i++;
        return raw;
      }
      if (s.charAt(i) === '\\') {
        var st = i; i++;
        while (i < n && /[A-Za-z]/.test(s.charAt(i))) i++;
        if (i === st + 1 && i < n) i++;
        return s.slice(st, i);
      }
      return s.charAt(i++);
    }
    function sub(raw) { return texToHTML(raw, false, depth + 1); }

    while (i < n) {
      var c = s.charAt(i);
      if (c === '\\') {
        i++;
        var m = /^[A-Za-z]+/.exec(s.slice(i));
        if (m) {
          var cmd = m[0]; i += cmd.length;
          if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'binom') {
            var a = readRawArg(), b = readRawArg();
            if (cmd === 'binom') out += '<span class="math-delim">(</span><span class="math-frac"><span class="math-num">' + sub(a) + '</span><span class="math-den">' + sub(b) + '</span></span><span class="math-delim">)</span>';
            else out += '<span class="math-frac"><span class="math-num">' + sub(a) + '</span><span class="math-den">' + sub(b) + '</span></span>';
          } else if (cmd === 'sqrt') {
            var idx = '';
            while (i < n && /\s/.test(s.charAt(i))) i++;
            if (s.charAt(i) === '[') {
              var ie = s.indexOf(']', i);
              if (ie > 0) { idx = s.slice(i + 1, ie); i = ie + 1; }
            }
            var ra = readRawArg();
            out += (idx ? '<sup class="math-root">' + sub(idx) + '</sup>' : '') + '<span class="math-sqrt"><span class="math-radical">√</span><span class="math-rad-body">' + sub(ra) + '</span></span>';
          } else if (cmd === 'text' || cmd === 'textrm' || cmd === 'mathrm' || cmd === 'operatorname' || cmd === 'textbf' || cmd === 'mathbf' || cmd === 'mathit' || cmd === 'textit') {
            var t = readRawArg();
            var inner = esc(t);
            if (cmd === 'textbf' || cmd === 'mathbf') inner = '<strong>' + inner + '</strong>';
            else if (cmd === 'mathit' || cmd === 'textit') inner = '<em>' + inner + '</em>';
            out += '<span class="math-text">' + inner + '</span>';
          } else if (cmd === 'left' || cmd === 'right') {
            while (i < n && s.charAt(i) === ' ') i++;
            var d = s.charAt(i);
            if (d === '\\') {
              i++; var dm = /^[A-Za-z]+/.exec(s.slice(i));
              if (dm) { i += dm[0].length; out += SYMBOLS[dm[0]] || ''; }
            } else {
              i++;
              if (d && d !== '.') out += '<span class="math-delim">' + esc(d) + '</span>';
            }
          } else if (BIG_OPS[cmd]) {
            out += '<span class="math-bigop">' + BIG_OPS[cmd] + '</span>';
          } else if (cmd === 'overline' || cmd === 'bar') {
            out += '<span class="math-overline">' + sub(readRawArg()) + '</span>';
          } else if (cmd === 'hat' || cmd === 'vec' || cmd === 'dot') {
            var accent = cmd === 'hat' ? '\u0302' : cmd === 'vec' ? '\u20d7' : '\u0307';
            out += '<span class="math-accent">' + sub(readRawArg()) + accent + '</span>';
          } else if (SYMBOLS[cmd]) {
            var sym = SYMBOLS[cmd];
            out += /^[A-Za-z]+$/.test(sym) ? '<span class="math-fn">' + sym + '</span>' : '<span class="math-sym">' + sym + '</span>';
          } else if (cmd === 'quad' || cmd === 'qquad') {
            out += ' ';
          } else {
            out += '<span class="math-cmd">' + esc(cmd) + '</span>';
          }
        } else {
          var ch = s.charAt(i); i++;
          if (ch === '\\') out += '<br>';
          else if (ch === ' ' || ch === ',' || ch === ';' || ch === ':') out += ' ';
          else if (ch === '!') { /* negative space */ }
          else if (ch === '{' || ch === '}' || ch === '%' || ch === '$' || ch === '&' || ch === '#' || ch === '_') out += esc(ch);
          else out += '<span class="math-sym">' + esc(ch) + '</span>';
        }
        continue;
      }
      if (c === '^' || c === '_') {
        i++;
        var argRaw = readRawArg();
        var tag = c === '^' ? 'sup' : 'sub';
        out += '<' + tag + ' class="math-' + tag + '">' + sub(argRaw) + '</' + tag + '>';
        continue;
      }
      if (c === '{') {
        var grp = readRawArg();
        out += sub(grp);
        continue;
      }
      if (c === '}') { i++; continue; }
      if (c === '&') { i++; continue; }
      if (c === '~') { i++; out += '\u00a0'; continue; }
      if (c === '\n') { i++; out += ' '; continue; }
      if (c === '-' && s.charAt(i + 1) === '-') { i += 2; out += '\u2212'; continue; }
      if (/[A-Za-z]/.test(c)) {
        var wi = i; i++;
        while (i < n && /[A-Za-z]/.test(s.charAt(i))) i++;
        var word = s.slice(wi, i);
        out += word.length > 1 ? '<span class="math-var">' + esc(word) + '</span>' : '<span class="math-var">' + esc(word) + '</span>';
        continue;
      }
      if (c === '*') { i++; out += '·'; continue; }
      out += esc(c); i++;
    }
    return out;
  }

  /* ================= syntax highlighting ================= */
  var ALIASES = {
    js: 'javascript', jsx: 'javascript', mjs: 'javascript', ts: 'typescript', tsx: 'typescript',
    py: 'python', kt: 'kotlin', kts: 'kotlin', 'c++': 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', h: 'c',
    cs: 'csharp', sh: 'bash', shell: 'bash', zsh: 'bash', yml: 'yaml', rs: 'rust', golang: 'go',
    html5: 'html', svg: 'xml', xhtml: 'html', jsonc: 'json', md: 'text', markdown: 'text', txt: 'text', text: 'text', plaintext: 'text'
  };
  var KW = {
    python: 'def class return if elif else for while in not and or is None True False import from as with try except finally raise pass break continue lambda yield global nonlocal assert del async await match case',
    javascript: 'var let const function return if else for while do switch case break continue new class extends super this typeof instanceof in of try catch finally throw async await yield import export from default delete void static get set',
    typescript: 'var let const function return if else for while do switch case break continue new class extends super this typeof instanceof in of try catch finally throw async await yield import export from default delete void static get set interface type enum implements public private protected readonly abstract declare namespace',
    kotlin: 'fun val var if else when for while do return class object interface data sealed enum package import is in as by companion override open abstract private public protected internal suspend lateinit init constructor this super try catch finally throw',
    java: 'public private protected class interface extends implements static final void int long double float boolean char byte short if else for while do switch case return new try catch finally throw throws import package this super abstract synchronized volatile transient native enum record var',
    c: 'int long short char float double void unsigned signed struct enum union typedef static const if else for while do switch case break continue return sizeof goto extern volatile register inline',
    cpp: 'int long short char float double void unsigned signed struct enum union typedef static const if else for while do switch case break continue return sizeof goto extern volatile register inline class public private protected virtual template typename namespace using new delete try catch throw auto nullptr',
    csharp: 'using namespace class struct interface public private protected internal static readonly const void int string bool double float decimal var if else for foreach while do switch case return new try catch finally throw async await get set override virtual abstract sealed partial enum record this base',
    php: 'function class public private protected static return if else elseif foreach for while echo print new try catch finally throw use namespace extends implements array isset unset empty',
    rust: 'fn let mut if else match for while loop return struct enum impl trait pub use mod crate self Self super where async await move ref dyn const static type unsafe extern as in',
    go: 'func package import var const type struct interface map chan go defer if else for range return switch case break continue select',
    sql: 'select from where insert into values update set delete create table alter drop index join left right inner outer on group by order having limit offset distinct as and or not null is in like between union all primary key foreign references default unique',
    bash: 'if then else elif fi for in do done while case esac function return export local echo cd ls grep sed awk cat mkdir rm cp mv sudo'
  };
  var LITERALS = 'true false null none undefined nil True False None NULL NaN Infinity self this';
  var BUILTINS = 'print len range str int float bool list dict set tuple open enumerate zip map filter sum min max sorted console window document Math JSON Array Object String Number Boolean Promise Date Map Set System out println String Integer Double List Set ArrayList HashMap printf scanf malloc free std cout cin endl vector string fmt Println len cap make new append Func Formatter';
  var CFG = {
    python: { lines: ['#'], blocks: [['"""', '"""'], ["'''", "'''"]], quotes: ['"', "'"], kw: KW.python },
    javascript: { lines: ['//'], blocks: [['/*', '*/']], quotes: ['"', "'", '`'], kw: KW.javascript },
    typescript: { lines: ['//'], blocks: [['/*', '*/']], quotes: ['"', "'", '`'], kw: KW.typescript },
    kotlin: { lines: ['//'], blocks: [['/*', '*/']], quotes: ['"', "'"], kw: KW.kotlin },
    java: { lines: ['//'], blocks: [['/*', '*/']], quotes: ['"', "'"], kw: KW.java },
    c: { lines: ['//'], blocks: [['/*', '*/']], quotes: ['"', "'"], kw: KW.c },
    cpp: { lines: ['//'], blocks: [['/*', '*/']], quotes: ['"', "'"], kw: KW.cpp },
    csharp: { lines: ['//'], blocks: [['/*', '*/']], quotes: ['"', "'"], kw: KW.csharp },
    php: { lines: ['//', '#'], blocks: [['/*', '*/']], quotes: ['"', "'"], kw: KW.php },
    rust: { lines: ['//'], blocks: [['/*', '*/']], quotes: ['"'], kw: KW.rust },
    go: { lines: ['//'], blocks: [['/*', '*/']], quotes: ['"', '`', "'"], kw: KW.go },
    sql: { lines: ['--'], blocks: [['/*', '*/']], quotes: ["'", '"'], kw: KW.sql, ci: true },
    bash: { lines: ['#'], blocks: [], quotes: ['"', "'"], kw: KW.bash, vars: true }
  };
  function kwSet(str, ci) {
    var o = {}, arr = str.split(/\s+/);
    for (var i = 0; i < arr.length; i++) if (arr[i]) o[ci ? arr[i].toLowerCase() : arr[i]] = true;
    return o;
  }
  function cls(kind, text) { return '<span class="syn-' + kind + '">' + esc(text) + '</span>'; }
  var RE_SH_VAR = /\$(?:\{[^}\n]*\}|[A-Za-z_][A-Za-z0-9_]*|[0-9@#?*!$-])/y;
  var RE_CODE_NUM = /(?:0[xX][0-9a-fA-F]+|0[bB][01]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/y;
  var RE_CSS_AT = /@[\w-]+/y;
  var RE_CSS_HEX = /#[0-9a-fA-F]{3,8}\b/y;
  var RE_CSS_NUM = /\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg|fr)?/y;
  var RE_JSON_NUM = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  var RE_JSON_LIT = /(?:true|false|null)\b/y;

  function hiGeneric(code, cfg) {
    var kws = kwSet(cfg.kw, cfg.ci), lits = kwSet(LITERALS, cfg.ci || cfg.ci === undefined), bis = kwSet(BUILTINS, cfg.ci);
    var out = '', i = 0, n = code.length, plain = '';
    function flushPlain() { if (plain) { out += esc(plain); plain = ''; } }
    function startsAt(str) { return code.substr(i, str.length) === str; }
    var quoteChars = cfg.quotes || [];
    function readString(q, multi) {
      var st = i; i += q.length;
      while (i < n) {
        var ch = code.charAt(i);
        if (ch === '\\' && i + 1 < n) { i += 2; continue; }
        if (code.substr(i, q.length) === q) { i += q.length; break; }
        if (!multi && ch === '\n') break;
        i++;
      }
      return code.slice(st, i);
    }
    while (i < n) {
      var c = code.charAt(i), matched = false, k;
      var blocks = cfg.blocks || [];
      for (k = 0; k < blocks.length; k++) {
        if (startsAt(blocks[k][0])) {
          var stB = i; var closeAt = code.indexOf(blocks[k][1], i + blocks[k][0].length);
          i = closeAt < 0 ? n : closeAt + blocks[k][1].length;
          flushPlain(); out += cls('com', code.slice(stB, i)); matched = true; break;
        }
      }
      if (matched) continue;
      var lines = cfg.lines || [];
      for (k = 0; k < lines.length; k++) {
        if (startsAt(lines[k])) {
          if (cfg.vars && lines[k] === '#' && i > 0 && !/\s/.test(code.charAt(i - 1))) break;
          var stL = i; var nl = code.indexOf('\n', i); i = nl < 0 ? n : nl;
          flushPlain(); out += cls('com', code.slice(stL, i)); matched = true; break;
        }
      }
      if (matched) continue;
      if (cfg.vars && c === '$') {
        RE_SH_VAR.lastIndex = i;
        var vm = RE_SH_VAR.exec(code);
        if (vm) { flushPlain(); out += cls('var', vm[0]); i += vm[0].length; continue; }
      }
      if (quoteChars.indexOf(c) >= 0) {
        var q = c, multi = (c === '`');
        flushPlain(); var rawS = readString(q, multi);
        out += cls('str', rawS); continue;
      }
      if (/[0-9]/.test(c) && (i === 0 || !/[A-Za-z_$]/.test(code.charAt(i - 1)))) {
        RE_CODE_NUM.lastIndex = i;
        var nm = RE_CODE_NUM.exec(code);
        if (nm) { flushPlain(); out += cls('num', nm[0]); i += nm[0].length; continue; }
      }
      if (/[A-Za-z_$@]/.test(c)) {
        var ws = i; i++;
        while (i < n && /[A-Za-z0-9_$]/.test(code.charAt(i))) i++;
        var word = code.slice(ws, i);
        var key = cfg.ci ? word.toLowerCase() : word;
        var la = i; while (la < n && /\s/.test(code.charAt(la))) la++;
        var kind = kws[key] ? 'kw' : lits[key] ? 'lit' : bis[key] ? 'builtin' : (code.charAt(la) === '(' ? 'fn' : '');
        flushPlain();
        out += kind ? cls(kind, word) : esc(word);
        continue;
      }
      plain += c; i++;
    }
    flushPlain();
    return out;
  }

  function hiHtml(code) {
    var out = '', i = 0, n = code.length;
    while (i < n) {
      if (code.substr(i, 4) === '<!--') {
        var ce = code.indexOf('-->', i + 4);
        var e = ce < 0 ? n : ce + 3;
        out += cls('com', code.slice(i, e)); i = e; continue;
      }
      var lt = code.indexOf('<', i);
      if (lt < 0) { out += esc(code.slice(i)); break; }
      if (lt > i) { out += esc(code.slice(i, lt)); i = lt; }
      if (!/^<\/?[A-Za-z!?]/.test(code.slice(i))) { out += '&lt;'; i++; continue; }
      var gt = i + 1, q = '';
      while (gt < n) {
        var ch = code.charAt(gt);
        if (q) { if (ch === q) q = ''; }
        else if (ch === '"' || ch === "'") q = ch;
        else if (ch === '>') break;
        gt++;
      }
      var tagText = code.slice(i, Math.min(gt + 1, n));
      out += hiTag(tagText);
      i = Math.min(gt + 1, n);
    }
    return out;
  }
  function hiTag(t) {
    var out = '', i = 0, n = t.length;
    var m = /^<\/?[A-Za-z][\w:.-]*/.exec(t);
    if (m) {
      var lead = m[0].slice(0, 2) === '</' ? '</' : (m[0].charAt(1) === '!' || m[0].charAt(1) === '?' ? m[0].slice(0, 2) : '<');
      out += cls('pun', lead) + cls('tag', m[0].slice(lead.length));
      i = m[0].length;
    }
    while (i < n) {
      var rest = t.slice(i);
      var strM = /^(?:[ \t]+)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/.exec(rest);
      if (strM) {
        var parts = strM[0].match(/^([ \t]+)([\s\S]*)$/);
        out += parts[1] + cls('str', parts[2]); i += strM[0].length; continue;
      }
      var attrM = /^[A-Za-z_:][\w:.-]*/.exec(rest);
      if (attrM) {
        var after = t.slice(i + attrM[0].length).match(/^\s*=/);
        out += cls(after ? 'attr' : 'tag', attrM[0]); i += attrM[0].length; continue;
      }
      out += esc(t.charAt(i)); i++;
    }
    return out;
  }
  function hiCss(code) {
    var out = '', i = 0, n = code.length;
    while (i < n) {
      if (code.substr(i, 2) === '/*') {
        var ce = code.indexOf('*/', i + 2); var e = ce < 0 ? n : ce + 2;
        out += cls('com', code.slice(i, e)); i = e; continue;
      }
      var c = code.charAt(i);
      if (c === '"' || c === "'") {
        var st = i, q = c; i++;
        while (i < n && code.charAt(i) !== q) { if (code.charAt(i) === '\\') i++; i++; }
        if (i < n) i++;
        out += cls('str', code.slice(st, i)); continue;
      }
      if (c === '@') {
        RE_CSS_AT.lastIndex = i;
        var am = RE_CSS_AT.exec(code);
        if (am) { out += cls('kw', am[0]); i += am[0].length; continue; }
      }
      if (c === '#') {
        RE_CSS_HEX.lastIndex = i;
        var hm = RE_CSS_HEX.exec(code);
        if (hm) { out += cls('num', hm[0]); i += hm[0].length; continue; }
      }
      if (/[0-9]/.test(c)) {
        RE_CSS_NUM.lastIndex = i;
        var nm = RE_CSS_NUM.exec(code);
        if (nm) { out += cls('num', nm[0]); i += nm[0].length; continue; }
      }
      if (/[A-Za-z_-]/.test(c)) {
        var ws = i; i++;
        while (i < n && /[\w-]/.test(code.charAt(i))) i++;
        var word = code.slice(ws, i);
        var la = i; while (la < n && /[ \t]/.test(code.charAt(la))) la++;
        out += code.charAt(la) === ':' ? cls('attr', word) : cls('tag', word);
        continue;
      }
      out += esc(c); i++;
    }
    return out;
  }
  function hiJson(code) {
    var out = '', i = 0, n = code.length;
    while (i < n) {
      var c = code.charAt(i);
      if (c === '"') {
        var st = i; i++;
        while (i < n) { if (code.charAt(i) === '\\') { i += 2; continue; } if (code.charAt(i) === '"') { i++; break; } i++; }
        var raw = code.slice(st, i);
        var la = i; while (la < n && /\s/.test(code.charAt(la))) la++;
        out += code.charAt(la) === ':' ? cls('key', raw) : cls('str', raw);
        continue;
      }
      if (c === '-' || (c >= '0' && c <= '9')) {
        RE_JSON_NUM.lastIndex = i;
        var nm = RE_JSON_NUM.exec(code);
        if (nm) { out += cls('num', nm[0]); i += nm[0].length; continue; }
      }
      RE_JSON_LIT.lastIndex = i;
      var lm = RE_JSON_LIT.exec(code);
      if (lm) { out += cls('lit', lm[0]); i += lm[0].length; continue; }
      out += esc(c); i++;
    }
    return out;
  }
  function hiYaml(code) {
    return code.split('\n').map(function (line) {
      var m = /^(\s*(?:-\s+)?)([^:#\s][^:#]*?)(:)(\s*)(.*)$/.exec(line);
      if (!m) {
        var cm = /^(\s*)(#.*)$/.exec(line);
        if (cm) return esc(cm[1]) + cls('com', cm[2]);
        var li = /^(\s*-\s+)(.*)$/.exec(line);
        if (li) return esc(li[1]) + hiYamlValue(li[2]);
        return esc(line);
      }
      return esc(m[1]) + cls('attr', m[2]) + cls('pun', m[3]) + esc(m[4]) + hiYamlValue(m[5]);
    }).join('\n');
  }
  function hiYamlValue(v) {
    var cEnd = v.search(/\s#/);
    var main = cEnd >= 0 ? v.slice(0, cEnd) : v, comment = cEnd >= 0 ? v.slice(cEnd) : '';
    var out;
    if (/^".*"$/.test(main) || /^'.*'$/.test(main)) out = cls('str', main);
    else if (/^(?:true|false|null|yes|no|on|off)\b/i.test(main)) out = cls('lit', main);
    else if (/^-?\d+(?:\.\d+)?$/.test(main)) out = cls('num', main);
    else out = esc(main);
    return out + (comment ? cls('com', comment) : '');
  }
  function highlight(code, lang) {
    try {
      var l = String(lang || '').toLowerCase();
      l = ALIASES[l] || l;
      if (!l || l === 'text') return esc(code);
      if (l === 'html' || l === 'xml') return hiHtml(code);
      if (l === 'css') return hiCss(code);
      if (l === 'json') return hiJson(code);
      if (l === 'yaml') return hiYaml(code);
      if (CFG[l]) return hiGeneric(code, CFG[l]);
      return esc(code);
    } catch (e) { return esc(code); }
  }

  /* ================= renderer ================= */
  function renderInline(list, mode, interactive) {
    var html = '';
    list = list || [];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      switch (t.type) {
        case 'text': html += esc(t.text); break;
        case 'br': html += '<br>'; break;
        case 'code': html += '<code>' + esc(t.text) + '</code>'; break;
        case 'strong': html += '<strong>' + renderInline(t.children, mode, interactive) + '</strong>'; break;
        case 'em': html += '<em>' + renderInline(t.children, mode, interactive) + '</em>'; break;
        case 'del': html += '<del>' + renderInline(t.children, mode, interactive) + '</del>'; break;
        case 'wikilink': html += '<span class="wikilink">[[' + esc(t.text) + ']]</span>'; break;
        case 'link': {
          var u = safeUrl(t.url, false);
          var inner = renderInline(t.children, mode, interactive);
          if (!u) { html += inner; break; }
          if (mode === 'editor') html += '<a href="' + esc(u) + '">' + inner + '</a>';
          else html += '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + inner + '</a>';
          break;
        }
        case 'image': {
          var iu = safeUrl(t.url, true);
          var alt = plainInline(t.children);
          if (!iu) { html += '<span class="img-fallback">[' + esc(alt || 'gambar') + ']</span>'; break; }
          html += '<img class="md-img" src="' + esc(iu) + '" alt="' + esc(alt) + '"' + (t.title ? ' title="' + esc(t.title) + '"' : '') + ' loading="lazy">';
          break;
        }
        case 'math': {
          var cls2 = t.display ? 'math math-display-inline' : 'math';
          html += '<span class="' + cls2 + '" data-tex="' + esc(t.tex) + '"' + (mode === 'editor' ? ' contenteditable="false"' : '') + '>' + texToHTML(t.tex, !!t.display) + '</span>';
          break;
        }
        default: if (t.text) html += esc(t.text);
      }
    }
    return html;
  }
  function plainInline(list) {
    var s = '';
    (list || []).forEach(function (t) {
      if (t.type === 'text' || t.type === 'code') s += t.text;
      else if (t.children) s += plainInline(t.children);
      else if (t.type === 'wikilink') s += t.text;
      else if (t.type === 'math') s += t.tex;
      else if (t.type === 'br') s += ' ';
    });
    return s;
  }

  function renderCode(t, mode, interactive) {
    var lang = t.lang || '';
    var codeLines = String(t.code || '').split('\n');
    var hi = highlight(t.code || '', lang);
    if (mode !== 'preview' || !interactive) {
      return '<pre class="code-pre" data-lang="' + esc(lang) + '"><code class="lang-' + esc(lang || 'text') + '">' + hi + '</code></pre>';
    }
    var longBlock = codeLines.length > 12;
    var langLabel = lang || 'teks';
    var html = '<div class="code-block' + (longBlock ? ' collapsed' : '') + '" data-lang="' + esc(lang) + '">' +
      '<div class="code-head"><span class="code-lang">' + esc(langLabel) + '</span><span class="code-actions">' +
      (longBlock ? '<button type="button" class="code-btn" data-code-toggle aria-expanded="false">Perluas</button>' : '') +
      '<button type="button" class="code-btn" data-code-copy aria-label="Salin kode">Salin</button></span></div>' +
      '<pre class="code-pre"><code class="lang-' + esc(lang || 'text') + '">' + hi + '</code></pre></div>';
    return html;
  }

  function renderListItem(li, mode, interactive, ordered) {
    var isTask = li.checked !== null && li.checked !== undefined;
    var kids = li.children || [];
    var first = kids.length && kids[0].type === 'paragraph' ? kids[0] : null;
    var leadInline = first ? renderInline(first.inline, mode, interactive) : '';
    var rest = (first ? kids.slice(1) : kids).map(function (b) { return renderBlock(b, mode, interactive); }).join('');
    var lineAttr = ' data-task-line="' + esc(li.line) + '"';
    if (mode === 'editor' && isTask) {
      return '<li class="check' + (li.checked ? ' done' : '') + '"' + lineAttr + '>' +
        '<span class="ms" contenteditable="false">' + (li.checked ? 'check_box' : 'check_box_outline_blank') + '</span>' +
        '<span class="task-text">' + leadInline + '</span>' + rest + '</li>';
    }
    if (isTask) {
      return '<li class="task-item' + (li.checked ? ' done' : '') + '"' + lineAttr + '>' +
        (interactive ? '<button type="button" class="task-box" role="checkbox" aria-checked="' + (li.checked ? 'true' : 'false') + '" aria-label="' + (li.checked ? 'Tandai belum selesai' : 'Tandai selesai') + '"' + lineAttr + '><span class="ms">' + (li.checked ? 'check_box' : 'check_box_outline_blank') + '</span></button>' : '') +
        '<span class="task-text">' + leadInline + '</span>' + rest + '</li>';
    }
    return '<li>' + leadInline + rest + '</li>';
  }

  function renderBlock(b, mode, interactive) {
    if (!b) return '';
    var kids;
    switch (b.type) {
      case 'paragraph':
        return '<p>' + renderInline(b.inline, mode, interactive) + '</p>';
      case 'heading':
        return '<h' + b.level + '>' + renderInline(b.inline, mode, interactive) + '</h' + b.level + '>';
      case 'hr': return '<hr>';
      case 'code': return renderCode(b, mode, interactive);
      case 'math':
        return '<div class="math-display" data-tex="' + esc(b.tex) + '"' + (mode === 'editor' ? ' contenteditable="false"' : '') + '>' + texToHTML(b.tex, true) + '</div>';
      case 'blockquote':
        kids = (b.children || []).map(function (c) { return renderBlock(c, mode, interactive); }).join('');
        return '<blockquote>' + kids + '</blockquote>';
      case 'table': {
        var align = b.align || [];
        var th = '', tr = '';
        for (var c = 0; c < b.header.length; c++) {
          var a = align[c] ? ' style="text-align:' + align[c] + '" data-align="' + align[c] + '"' : '';
          th += '<th' + a + '>' + renderInline(b.header[c], mode, interactive) + '</th>';
        }
        for (var r = 0; r < b.rows.length; r++) {
          tr += '<tr>';
          for (var c2 = 0; c2 < b.rows[r].length; c2++) {
            var a2 = align[c2] ? ' style="text-align:' + align[c2] + '"' : '';
            tr += '<td' + a2 + '>' + renderInline(b.rows[r][c2], mode, interactive) + '</td>';
          }
          tr += '</tr>';
        }
        return '<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel"><table><thead><tr>' + th + '</tr></thead>' +
          (tr ? '<tbody>' + tr + '</tbody>' : '') + '</table></div>';
      }
      case 'list': {
        var tag = b.ordered ? 'ol' : 'ul';
        var hasTask = b.items.some(function (it) { return it.checked !== null && it.checked !== undefined; });
        var startAttr = b.ordered && b.start !== 1 ? ' start="' + b.start + '"' : '';
        var lis = b.items.map(function (it) {
          return renderListItem(it, mode, interactive, b.ordered);
        }).join('');
        return '<' + tag + ' class="' + (hasTask ? 'task-list' : 'md-list') + '"' + startAttr + '>' + lis + '</' + tag + '>';
      }
      default:
        if (b.children) return (b.children || []).map(function (c) { return renderBlock(c, mode, interactive); }).join('');
        return '';
    }
  }

  function render(ast, opts) {
    opts = opts || {};
    var mode = opts.mode || 'preview';
    var interactive = opts.interactive !== false && mode === 'preview';
    if (!ast || !ast.children) return '';
    var html = '';
    try {
      for (var i = 0; i < ast.children.length; i++) html += renderBlock(ast.children[i], mode, interactive);
    } catch (e) {
      return '<p>' + esc('Gagal merender catatan.') + '</p>';
    }
    return html;
  }

  /* ================= plain text (search) ================= */
  function plain(astOrSrc) {
    var ast = typeof astOrSrc === 'string' ? parse(astOrSrc) : astOrSrc;
    var parts = [];
    function inl(list) {
      (list || []).forEach(function (t) {
        if (t.type === 'text' || t.type === 'code') parts.push(t.text);
        else if (t.type === 'wikilink') parts.push(t.text);
        else if (t.type === 'math') parts.push(t.tex);
        else if (t.children) inl(t.children);
        else if (t.type === 'br') parts.push('\n');
      });
    }
    function walk(bs) {
      (bs || []).forEach(function (b) {
        if (!b) return;
        if (b.type === 'paragraph' || b.type === 'heading') inl(b.inline);
        else if (b.type === 'code') parts.push(b.code);
        else if (b.type === 'math') parts.push(b.tex);
        else if (b.type === 'blockquote') walk(b.children);
        else if (b.type === 'list') b.items.forEach(function (it) { if (it.checked !== null) parts.push(it.checked ? '[x]' : '[ ]'); walk(it.children); });
        else if (b.type === 'table') {
          b.header.forEach(function (c) { inl(c); parts.push(' '); });
          b.rows.forEach(function (r) { r.forEach(function (c) { inl(c); parts.push(' '); }); });
        }
      });
    }
    walk(ast && ast.children);
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  /* ================= task toggle ================= */
  function toggleTask(src, line) {
    var lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
    var idx = (Number(line) || 0) - 1;
    if (idx < 0 || idx >= lines.length) return null;
    var re = /^(\s*(?:[-+*]|\d{1,9}[.)])\s+\[)([ xX])(\])/;
    var m = re.exec(lines[idx]);
    if (!m) return null;
    lines[idx] = m[1] + (m[2].toLowerCase() === 'x' ? ' ' : 'x') + m[3] + lines[idx].slice(m[0].length);
    return lines.join('\n');
  }

  /* ================= opt-in auto-format suggestions ================= */
  function lineKind(l) {
    if (/^\s*$/.test(l)) return 'blank';
    if (/^\s*(?:[-+*]|\d{1,9}[.)])\s+/.test(l)) return 'md';
    if (/^\s*(?:#{1,6}\s|>|```|~~~|\$\$|\|)/.test(l)) return 'md';
    return 'plain';
  }
  function findRuns(lines, test, minCount) {
    var runs = [], i = 0, n = lines.length;
    while (i < n) {
      if (!test(lines[i], i)) { i++; continue; }
      var start = i, idxs = [i], j = i + 1;
      while (j < n) {
        if (test(lines[j], j)) { idxs.push(j); j++; continue; }
        if (/^\s*$/.test(lines[j])) {
          var k = j; while (k < n && /^\s*$/.test(lines[k])) k++;
          if (k < n && test(lines[k], k)) { j = k; continue; }
        }
        break;
      }
      if (idxs.length >= minCount) runs.push({ start: start, end: idxs[idxs.length - 1], idxs: idxs });
      i = j > i ? j : i + 1;
    }
    return runs;
  }
  var RE_KV = /^([A-Za-z][A-Za-z0-9 _().\/-]{0,28}):[ \t]+(.+)$/;
  function isKv(l) {
    if (lineKind(l) !== 'plain') return false;
    if (RE_STEP.test(l)) return false;
    var m = RE_KV.exec(l.trim());
    if (!m) return false;
    if (/^[a-z]+$/i.test(m[1]) && /^\/\//.test(m[2])) return false;
    if (/^\d+$/.test(m[1])) return false;
    return true;
  }
  var RE_STEP = /^\s*(?:(Step|Langkah|Tahap)\s*(\d+)\s*[:.)\-]\s*|(\d+)\s*[):]\s+)(.+)$/i;
  function isStep(l) {
    if (lineKind(l) !== 'plain') return false;
    return RE_STEP.test(l);
  }
  var RE_CMP = /^(.+?)\s+(?:vs\.?|versus)\s+(.+)$/i;
  function isCmp(l) { return lineKind(l) === 'plain' && RE_CMP.test(l.trim()); }

  function suggest(src) {
    var text = String(src == null ? '' : src).replace(/\r\n?/g, '\n');
    if (!text.trim()) return [];
    var lines = text.split('\n');
    var candidates = [];
    findRuns(lines, isKv, 2).forEach(function (r) {
      var out = [];
      r.idxs.forEach(function (idx) {
        var m = RE_KV.exec(lines[idx].trim());
        out.push('- **' + m[1].trim() + ':** ' + m[2]);
      });
      candidates.push({
        kind: 'kv', start: r.start, end: r.end, lines: out,
        label: 'Data kunci–nilai',
        detail: r.idxs.length + ' baris "Kunci: Nilai" dirapikan menjadi daftar poin dengan kunci tebal. Teks tidak diubah.'
      });
    });
    findRuns(lines, isStep, 2).forEach(function (r) {
      var out = [], n = 0;
      r.idxs.forEach(function (idx) {
        var m = RE_STEP.exec(lines[idx]);
        if (!m) return;
        n++;
        var num = m[2] || m[3] || String(n);
        var label = m[1] ? (m[1].charAt(0).toUpperCase() + m[1].slice(1) + ' ' + m[2] + ':') : '';
        out.push(num + '. ' + (label ? '**' + label + '** ' : '') + m[4]);
      });
      if (out.length >= 2) candidates.push({
        kind: 'steps', start: r.start, end: r.end, lines: out,
        label: 'Langkah berurutan',
        detail: out.length + ' langkah dirapikan menjadi daftar bernomor, urutan dan teks tetap.'
      });
    });
    findRuns(lines, isCmp, 2).forEach(function (r) {
      var out = [];
      r.idxs.forEach(function (idx) {
        var m = RE_CMP.exec(lines[idx].trim());
        if (m) out.push('- **' + m[1].trim() + '** vs **' + m[2].trim() + '**');
      });
      if (out.length >= 2) candidates.push({
        kind: 'compare', start: r.start, end: r.end, lines: out,
        label: 'Data perbandingan',
        detail: out.length + ' baris perbandingan "A vs B" dirapikan menjadi daftar poin.'
      });
    });
    // drop overlapping ranges (earlier/longer first), sort by position
    candidates.sort(function (a, b) { return a.start - b.start || (b.end - b.start) - (a.end - a.start); });
    var chosen = [];
    candidates.forEach(function (c) {
      var overlap = chosen.some(function (o) { return !(c.end < o.start || c.start > o.end); });
      if (!overlap) chosen.push(c);
    });
    return chosen.map(function (c) {
      var replaced = lines.slice(0, c.start).concat(c.lines, lines.slice(c.end + 1)).join('\n');
      return {
        kind: c.kind, label: c.label, detail: c.detail, start: c.start, end: c.end,
        lines: c.lines.slice(), source: replaced, preview: c.lines.join('\n')
      };
    });
  }
  function applySuggestions(src, suggestions) {
    var text = String(src == null ? '' : src).replace(/\r\n?/g, '\n');
    if (!suggestions || !suggestions.length) return text;
    var lines = text.split('\n');
    // bottom-up so earlier ranges stay valid; ranges come from the same source snapshot
    suggestions.slice().sort(function (a, b) { return b.start - a.start; }).forEach(function (s) {
      if (!s || !s.lines || s.start < 0 || s.end < s.start) return;
      Array.prototype.splice.apply(lines, [s.start, s.end - s.start + 1].concat(s.lines));
    });
    return lines.join('\n');
  }

  var api = {
    esc: esc, parse: parse, parseInline: parseInline, render: render, plain: plain,
    highlight: highlight, texToHTML: texToHTML, toggleTask: toggleTask,
    suggest: suggest, safeUrl: safeUrl, applySuggestions: applySuggestions
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.VelaMD = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));

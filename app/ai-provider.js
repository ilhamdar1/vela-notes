/* Vela Notes AI — provider protocol, error mapping, agent loop. Pure logic, transport injected. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.VelaAICore = root.VelaAICore || {};
    for (var k in api) if (Object.prototype.hasOwnProperty.call(api, k)) root.VelaAICore[k] = api[k];
  }
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var PROVIDERS = [
    { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', hint: 'Endpoint resmi OpenAI. Kunci dari platform.openai.com.' },
    { id: 'compatible', label: 'OpenAI-compatible', baseUrl: '', hint: 'Server lain yang mendukung /chat/completions (mis. server lokal, OpenRouter, Groq, Together).' }
  ];

  function trimBase(baseUrl) { return String(baseUrl == null ? '' : baseUrl).trim().replace(/\/+$/, ''); }
  function providerById(id) {
    for (var i = 0; i < PROVIDERS.length; i++) if (PROVIDERS[i].id === id) return PROVIDERS[i];
    return PROVIDERS[0];
  }

  function buildChatRequest(config, messages, tools) {
    var cfg = config || {};
    var url = trimBase(cfg.baseUrl) + '/chat/completions';
    var body = { model: String(cfg.model || ''), messages: messages || [] };
    if (tools && tools.length) { body.tools = tools; body.tool_choice = 'auto'; }
    return {
      url: url, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(body)
    };
  }
  function buildModelsRequest(config) {
    return { url: trimBase((config || {}).baseUrl) + '/models', method: 'GET', headers: { 'Accept': 'application/json' }, body: '' };
  }

  function parseModelsResponse(text) {
    try {
      var j = JSON.parse(text);
      var arr = Array.isArray(j && j.data) ? j.data : (Array.isArray(j && j.models) ? j.models : []);
      var out = [];
      arr.forEach(function (m) {
        var id = typeof m === 'string' ? m : (m && (m.id || m.name)) ? String(m.id || m.name) : '';
        if (id && out.indexOf(id) === -1) out.push(id);
      });
      out.sort();
      return { ok: true, models: out };
    } catch (e) { return { ok: false, error: { code: 'malformed' } }; }
  }

  function contentText(c) {
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) {
      return c.map(function (part) {
        if (typeof part === 'string') return part;
        if (part && (part.type === 'text' || part.type === 'output_text') && typeof part.text === 'string') return part.text;
        return '';
      }).join('');
    }
    return '';
  }

  /* -> {ok:true, content, toolCalls:[{id,name,arguments}], finishReason} | {ok:false, error:{code}} */
  function parseChatResponse(text) {
    var j;
    try { j = JSON.parse(String(text == null ? '' : text)); }
    catch (e) { return { ok: false, error: { code: 'malformed' } }; }
    if (!j || typeof j !== 'object') return { ok: false, error: { code: 'malformed' } };
    if (j.error && !Array.isArray(j.choices)) return { ok: false, error: { code: 'provider_error', detail: String(j.error.code || j.error.type || '') } };
    if (!Array.isArray(j.choices) || !j.choices.length) return { ok: false, error: { code: 'malformed' } };
    var choice = j.choices[0] || {};
    var msg = choice.message || {};
    var content = contentText(msg.content);
    var toolCalls = [];
    if (Array.isArray(msg.tool_calls)) {
      msg.tool_calls.forEach(function (tc, idx) {
        if (!tc || !tc.function || !tc.function.name) return;
        var args = tc.function.arguments;
        if (args && typeof args === 'object') args = JSON.stringify(args);
        toolCalls.push({ id: String(tc.id || ('call_' + idx)), name: String(tc.function.name), arguments: typeof args === 'string' && args.trim() ? args : '{}' });
      });
    } else if (msg.function_call && msg.function_call.name) {
      var fa = msg.function_call.arguments;
      if (fa && typeof fa === 'object') fa = JSON.stringify(fa);
      toolCalls.push({ id: 'call_legacy', name: String(msg.function_call.name), arguments: typeof fa === 'string' && fa.trim() ? fa : '{}' });
    }
    var finish = String(choice.finish_reason || '');
    if (!content && !toolCalls.length) {
      if (finish === 'content_filter') return { ok: false, error: { code: 'filtered' } };
      return { ok: false, error: { code: 'empty_response' } };
    }
    return { ok: true, content: content, toolCalls: toolCalls, finishReason: finish };
  }

  function bodyText(body) {
    if (body == null) return '';
    if (typeof body === 'string') return body;
    try { return JSON.stringify(body); } catch (e) { return ''; }
  }

  function httpErrorCode(status, body) {
    var s = Number(status) || 0;
    var t = bodyText(body).toLowerCase();
    if (s === 401 || s === 403) return 'invalid_key';
    if (s === 402) return 'insufficient_quota';
    if (s === 429) return /insufficient_quota|quota|billing|credit|saldo/.test(t) ? 'insufficient_quota' : 'rate_limit';
    if (s === 400 || s === 404 || s === 413 || s === 422) {
      if (/context_length_exceeded|maximum context length|context window|too many tokens|reduce the length|prompt is too long|request too large/.test(t)) return 'context_length';
      if (/tool.*(not supported|unsupported)|function calling.*(not supported|unsupported)|does not support tools|tools.*not supported/.test(t)) return 'tools_unsupported';
      if (/model_not_found|does not exist|unknown model|invalid model|model.*not found|not found.*model|no such model|unsupported model/.test(t)) return 'model_not_found';
      if (s === 404) return 'endpoint_not_found';
      if (s === 413) return 'context_length';
      return 'bad_request';
    }
    if (s === 408 || s === 504) return 'timeout';
    if (s >= 500) return 'provider_unavailable';
    if (s === 0) return 'network';
    return 'http_' + s;
  }

  var ERROR_TEXT = {
    invalid_key: ['Kunci API ditolak', 'Penyedia menolak kunci API (401/403). Periksa kembali kunci di Pengaturan AI, lalu simpan ulang.', false],
    insufficient_quota: ['Kredit atau kuota habis', 'Kredit/kuota API Anda di penyedia tidak mencukupi. Isi ulang saldo di penyedia lalu coba lagi.', false],
    rate_limit: ['Terlalu banyak permintaan', 'Penyedia membatasi laju permintaan (rate limit). Tunggu sebentar lalu coba lagi.', true],
    context_length: ['Konteks terlalu panjang', 'Catatan atau percakapan melebihi batas panjang konteks model. Coba lebih sedikit catatan atau percakapan baru.', false],
    model_not_found: ['Model tidak tersedia', 'Model yang dipilih tidak dikenali penyedia. Pilih model lain di Pengaturan AI.', false],
    tools_unsupported: ['Model tidak mendukung tool', 'Model ini tidak mendukung pemanggilan tool. Pilih model lain yang mendukung function calling.', false],
    endpoint_not_found: ['Endpoint tidak ditemukan', 'Alamat server tidak memiliki endpoint yang dituju. Periksa Base URL di Pengaturan AI (biasanya berakhiran /v1).', false],
    bad_request: ['Permintaan ditolak penyedia', 'Penyedia menolak format permintaan. Periksa model dan Base URL di Pengaturan AI.', false],
    provider_unavailable: ['Penyedia sedang tidak tersedia', 'Server penyedia sedang bermasalah atau sibuk. Coba lagi beberapa saat lagi.', true],
    provider_error: ['Penyedia mengembalikan kesalahan', 'Penyedia mengembalikan kesalahan. Coba lagi atau periksa pengaturan model.', true],
    network: ['Tidak dapat terhubung', 'Periksa koneksi internet Anda lalu coba lagi.', true],
    timeout: ['Waktu permintaan habis', 'Penyedia tidak merespons tepat waktu. Coba lagi.', true],
    tls: ['Koneksi aman gagal', 'Sertifikat TLS server tidak dapat diverifikasi. Periksa Base URL.', false],
    invalid_url: ['Base URL tidak valid', 'Gunakan alamat HTTPS yang valid.', false],
    insecure_url: ['Base URL tidak aman', 'Hanya HTTPS yang diizinkan untuk mengirim kunci API.', false],
    too_large: ['Data terlalu besar', 'Permintaan atau respons melebihi batas ukuran yang aman.', false],
    malformed: ['Respons tidak valid', 'Penyedia mengirim respons yang tidak dapat dibaca. Coba lagi.', true],
    empty_response: ['Respons kosong', 'Model tidak mengembalikan jawaban. Coba lagi atau ganti model.', true],
    filtered: ['Jawaban diblokir', 'Penyedia memblokir jawaban karena kebijakan kontennya. Ubah permintaan Anda.', false],
    cancelled: ['Dihentikan', 'Generasi dihentikan.', false],
    no_key: ['Kunci API belum tersimpan', 'Hubungkan AI Agent dan simpan kunci API terlebih dahulu.', false],
    key_scope: ['Kunci API dilindungi', 'Kunci hanya dikirim ke server yang Anda simpan di konfigurasi. Simpan ulang konfigurasi dengan kunci untuk server baru.', false],
    not_configured: ['AI Agent belum terhubung', 'Hubungkan AI Agent terlebih dahulu lewat Pengaturan AI.', false],
    tool_limit: ['Terlalu banyak langkah', 'AI melakukan terlalu banyak pemanggilan tool. Coba pertanyaan yang lebih spesifik.', false],
    vault_off: ['Akses Vault dimatikan', 'Aktifkan akses Vault bila ingin AI membaca catatan Anda.', false],
    http: ['Permintaan gagal', 'Penyedia menolak permintaan. Coba lagi.', true],
    unknown: ['Terjadi kesalahan', 'Permintaan AI gagal. Coba lagi.', true]
  };

  /* Accepts normalized {code} | native bridge result {ok:false, error, status, body} | Error. Never echoes secrets. */
  function describeError(err) {
    var code = '';
    if (!err) code = 'unknown';
    else if (typeof err === 'string') code = err;
    else if (err.code) code = String(err.code);
    else if (err.error === 'http') code = httpErrorCode(err.status, err.body);
    else if (err.error) code = String(err.error);
    else code = 'unknown';
    if (code === 'http' || /^http_\d+$/.test(code)) code = 'bad_request';
    if (!Object.prototype.hasOwnProperty.call(ERROR_TEXT, code)) code = 'unknown';
    var row = ERROR_TEXT[code];
    return { code: code, title: row[0], message: row[1], retryable: !!row[2] };
  }

  function validateConfig(cfg) {
    cfg = cfg || {};
    var url = trimBase(cfg.baseUrl);
    if (!url) return { ok: false, error: 'invalid_url' };
    if (!/^https:\/\//i.test(url)) return { ok: false, error: 'insecure_url' };
    if (url.length > 300) return { ok: false, error: 'invalid_url' };
    if (!String(cfg.model || '').trim()) return { ok: false, error: 'invalid_model' };
    return { ok: true, config: { provider: cfg.provider === 'compatible' ? 'compatible' : 'openai', baseUrl: url, model: String(cfg.model).trim() } };
  }

  /* Runs the tool-calling loop. opts: {system, messages, tools, chat, execute, maxIters, onEvent} */
  function runAgent(opts) {
    var maxIters = Math.max(1, Number(opts.maxIters) || 6);
    var convo = [{ role: 'system', content: opts.system }];
    (opts.messages || []).forEach(function (m) {
      if (!m) return;
      if (m.role === 'user' || m.role === 'assistant') convo.push({ role: m.role, content: String(m.content || '') });
    });
    var toolLog = [], iter = 0;
    function event(ev) { if (opts.onEvent) { try { opts.onEvent(ev); } catch (e) {} } }

    function next() {
      if (iter >= maxIters) return Promise.resolve({ ok: false, error: { code: 'tool_limit' }, toolLog: toolLog });
      iter++;
      event({ type: 'status', text: iter === 1 ? 'Menghubungi penyedia\u2026' : 'Menjalankan langkah ' + iter + '\u2026' });
      var p;
      try { p = Promise.resolve(opts.chat(convo.slice(), opts.tools || [])); }
      catch (e) { p = Promise.reject(e); }
      return p.then(function (res) {
        if (!res || !res.ok) {
          return { ok: false, error: res && res.error ? res.error : { code: 'malformed' }, toolLog: toolLog };
        }
        var calls = Array.isArray(res.toolCalls) ? res.toolCalls : [];
        if (!calls.length) {
          event({ type: 'status', text: '' });
          return { ok: true, content: String(res.content || ''), iterations: iter, toolLog: toolLog };
        }
        convo.push({
          role: 'assistant', content: res.content || '',
          tool_calls: calls.map(function (c) { return { id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments || '{}' } }; })
        });
        calls.forEach(function (c) {
          var result;
          var parsed = null;
          try { parsed = (c.arguments || '{}').trim() ? JSON.parse(c.arguments) : {}; }
          catch (e) { parsed = null; }
          if (parsed === null) result = { ok: false, error: 'invalid_args', message: 'Argumen tool bukan JSON yang valid.' };
          else {
            try { result = opts.execute(c.name, parsed, c.id); }
            catch (e) { result = { ok: false, error: 'tool_failed', message: 'Tool gagal dijalankan.' }; }
          }
          if (!result || typeof result !== 'object') result = { ok: false, error: 'tool_failed', message: 'Tool tidak mengembalikan hasil.' };
          toolLog.push({ name: c.name, ok: result.ok !== false, error: result.error || '', proposal: !!result.proposal });
          event({ type: 'tool', name: c.name, ok: result.ok !== false, result: result });
          var content;
          try { content = JSON.stringify(result); } catch (e) { content = '{"ok":false,"error":"tool_failed"}'; }
          if (content.length > 14000) content = content.slice(0, 14000) + '"\u2026"}';
          convo.push({ role: 'tool', tool_call_id: c.id, content: content });
        });
        return next();
      }).catch(function (e) {
        var code = e && e.code ? e.code : (e && e.error ? e.error : 'unknown');
        return { ok: false, error: { code: code }, toolLog: toolLog };
      });
    }
    return next();
  }

  return {
    PROVIDERS: PROVIDERS, trimBase: trimBase, providerById: providerById,
    buildChatRequest: buildChatRequest, buildModelsRequest: buildModelsRequest, parseModelsResponse: parseModelsResponse,
    parseChatResponse: parseChatResponse, httpErrorCode: httpErrorCode, describeError: describeError,
    validateConfig: validateConfig, runAgent: runAgent
  };
});

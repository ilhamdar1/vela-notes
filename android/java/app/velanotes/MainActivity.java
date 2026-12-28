package app.velanotes;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final int REQ_PICK_TREE = 1001;
    private static final String PREFS_STORAGE = "vela_storage";
    private static final String KEY_TREE_URI = "tree_uri";

    private WebView web;
    private AiClient ai;
    private final ExecutorService ioExec = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        web = new WebView(this);
        ai = new AiClient(web);
        setContentView(web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setSupportZoom(false);

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.setBackgroundColor(Color.parseColor("#F2F1EE"));
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u == null || !"velanotes.local".equals(u.getHost())) return null;
                String p = u.getPath();
                if (p == null || p.isEmpty() || p.equals("/")) p = "/index.html";
                if (p.startsWith("/")) p = p.substring(1);
                if (p.contains("..")) return null;
                try {
                    InputStream in = getAssets().open("www/" + p);
                    String mime = "application/octet-stream";
                    if (p.endsWith(".html")) mime = "text/html";
                    else if (p.endsWith(".js")) mime = "application/javascript";
                    else if (p.endsWith(".css")) mime = "text/css";
                    else if (p.endsWith(".woff2")) mime = "font/woff2";
                    else if (p.endsWith(".png")) mime = "image/png";
                    else if (p.endsWith(".svg")) mime = "image/svg+xml";
                    Map<String, String> h = new HashMap<>();
                    boolean immutable = p.endsWith(".woff2") || p.endsWith(".png") || p.endsWith(".svg");
                    h.put("Cache-Control", immutable ? "max-age=86400" : "no-cache");
                    return new WebResourceResponse(mime, "UTF-8", 200, "OK", h, in);
                } catch (Exception e) {
                    return null;
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u == null) return false;
                if ("velanotes.local".equals(u.getHost())) return false;
                openExternal(u.toString());
                return true;
            }
        });

        if (b == null) web.loadUrl("https://velanotes.local/index.html");

        else web.restoreState(b);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (ai != null) ai.shutdown();
        ioExec.shutdownNow();
        if (web != null) {
            ViewGroup vg = (ViewGroup) web.getParent();
            if (vg != null) vg.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int reqCode, int resCode, Intent data) {
        super.onActivityResult(reqCode, resCode, data);
        if (reqCode == REQ_PICK_TREE && resCode == Activity.RESULT_OK && data != null && data.getData() != null) {
            Uri treeUri = data.getData();
            try {
                int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
                getContentResolver().takePersistableUriPermission(treeUri, flags);
            } catch (Exception ignored) {}
            SharedPreferences sp = getSharedPreferences(PREFS_STORAGE, MODE_PRIVATE);
            sp.edit().putString(KEY_TREE_URI, treeUri.toString()).apply();
            final String label = folderLabel(treeUri);
            runOnUiThread(() -> web.evaluateJavascript(
                "window.__onFolderPicked&&window.__onFolderPicked(" + JSONObject.quote(label) + ")", null));
        }
    }

    private Uri getSavedTreeUri() {
        SharedPreferences sp = getSharedPreferences(PREFS_STORAGE, MODE_PRIVATE);
        String raw = sp.getString(KEY_TREE_URI, "");
        if (raw == null || raw.isEmpty()) return null;
        try { return Uri.parse(raw); } catch (Exception e) { return null; }
    }

    private String folderLabel(Uri treeUri) {
        if (treeUri == null) return "";
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            if (docId != null && !docId.isEmpty()) {
                int idx = docId.indexOf(':');
                String path = idx >= 0 ? docId.substring(idx + 1) : docId;
                return path.isEmpty() ? docId : path;
            }
        } catch (Exception ignored) {}
        String seg = treeUri.getLastPathSegment();
        return seg == null ? "Folder terpilih" : seg;
    }

    private Map<String, Uri> listChildren(Uri treeUri, Uri parentDocUri, boolean wantDir) {
        Map<String, Uri> map = new HashMap<>();
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, DocumentsContract.getDocumentId(parentDocUri));
        String[] cols = new String[] {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE
        };
        try (Cursor c = getContentResolver().query(childrenUri, cols, null, null, null)) {
            if (c != null) {
                while (c.moveToNext()) {
                    String docId = c.getString(0);
                    String name = c.getString(1);
                    String mime = c.getString(2);
                    boolean isDir = DocumentsContract.Document.MIME_TYPE_DIR.equals(mime);
                    if (isDir == wantDir && name != null && !map.containsKey(name)) {
                        map.put(name, DocumentsContract.buildDocumentUriUsingTree(treeUri, docId));
                    }
                }
            }
        } catch (Exception ignored) {}
        return map;
    }

    private Uri ensureDirCached(Uri treeUri, String folderPath, Map<String, Uri> dirCache) throws Exception {
        String key = folderPath == null ? "" : folderPath.trim();
        Uri cached = dirCache.get(key);
        if (cached != null) return cached;
        Uri cur = dirCache.get("");
        if (cur == null) {
            cur = DocumentsContract.buildDocumentUriUsingTree(treeUri, DocumentsContract.getTreeDocumentId(treeUri));
            dirCache.put("", cur);
        }
        if (key.isEmpty()) return cur;
        String[] parts = key.split("/");
        StringBuilder acc = new StringBuilder();
        for (String raw : parts) {
            String name = sanitizeName(raw);
            if (name.isEmpty()) continue;
            if (acc.length() > 0) acc.append('/');
            acc.append(name);
            String subKey = acc.toString();
            Uri next = dirCache.get(subKey);
            if (next == null) {
                Map<String, Uri> dirs = listChildren(treeUri, cur, true);
                next = dirs.get(name);
                if (next == null) {
                    next = DocumentsContract.createDocument(getContentResolver(), cur, DocumentsContract.Document.MIME_TYPE_DIR, name);
                }
                if (next == null) throw new Exception("mkdir_failed");
                dirCache.put(subKey, next);
            }
            cur = next;
        }
        dirCache.put(key, cur);
        return cur;
    }

    private static String sanitizeName(String raw) {
        if (raw == null) return "";
        return raw.replaceAll("[\\\\/:*?\"<>|\\r\\n]+", " ").trim();
    }

    private void writeTextFile(Uri docUri, String text) throws Exception {
        byte[] bytes = (text == null ? "" : text).getBytes(StandardCharsets.UTF_8);
        try (OutputStream out = getContentResolver().openOutputStream(docUri, "wt")) {
            if (out == null) throw new Exception("open_failed");
            out.write(bytes);
        } catch (IllegalArgumentException e) {
            try (OutputStream out = getContentResolver().openOutputStream(docUri, "w")) {
                if (out == null) throw new Exception("open_failed");
                out.write(bytes);
            }
        }
    }

    private JSONObject readConfig() {
        try {
            String s = SecureStore.load(this);
            if (s != null && !s.isEmpty()) return new JSONObject(s);
        } catch (Exception ignored) {}
        return null;
    }

    private static String hostOf(String url) {
        try {
            if (url == null || !url.startsWith("https://")) return "";
            String h = new URL(url).getHost();
            return h == null ? "" : h.toLowerCase();
        } catch (Exception e) {
            return "";
        }
    }

    @Override
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("(function(){try{return !!(window.__onBack&&window.__onBack());}catch(e){return false;}})()", value -> {
            if (!"true".equals(value) && !isFinishing() && !isDestroyed()) finish();
        });
    }

    private void openExternal(String url) {
        if (url == null) return;
        String low = url.toLowerCase();
        if (!(low.startsWith("http://") || low.startsWith("https://") || low.startsWith("mailto:") || low.startsWith("tel:"))) return;
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception e) {
            // no handler installed; ignore
        }
    }

    public class Bridge {
        @JavascriptInterface
        public void openUrl(final String url) {
            runOnUiThread(() -> openExternal(url));
        }

        @JavascriptInterface
        public String notesFolderInfo() {
            JSONObject o = new JSONObject();
            try {
                Uri u = getSavedTreeUri();
                o.put("set", u != null);
                o.put("label", u != null ? folderLabel(u) : "");
            } catch (Exception ignored) {}
            return o.toString();
        }

        @JavascriptInterface
        public void pickNotesFolder() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                    startActivityForResult(i, REQ_PICK_TREE);
                } catch (Exception e) {
                    web.evaluateJavascript("window.__onNotesSynced&&window.__onNotesSynced({ok:false,error:'picker_unavailable'})", null);
                }
            });
        }

        @JavascriptInterface
        public void syncNotesToFolder(final String notesJson, final boolean notify) {
            final Uri treeUri = getSavedTreeUri();
            if (treeUri == null) {
                if (notify) {
                    runOnUiThread(() -> web.evaluateJavascript(
                        "window.__onNotesSynced&&window.__onNotesSynced({ok:false,error:'no_folder'})", null));
                }
                return;
            }
            ioExec.execute(() -> {
                try {
                    JSONArray arr = new JSONArray(notesJson == null ? "[]" : notesJson);
                    Set<String> usedPaths = new HashSet<>();
                    Map<String, Uri> dirCache = new HashMap<>();
                    Map<Uri, Map<String, Uri>> fileCache = new HashMap<>();
                    int count = 0;
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject n = arr.optJSONObject(i);
                        if (n == null) continue;
                        String folder = n.optString("folder", "");
                        String title = sanitizeName(n.optString("title", ""));
                        if (title.isEmpty()) title = "Tanpa judul";
                        String id = sanitizeName(n.optString("id", String.valueOf(i)));
                        String key = folder.toLowerCase() + "/" + title.toLowerCase();
                        String fileName = title;
                        if (usedPaths.contains(key)) {
                            String shortId = id.length() > 4 ? id.substring(id.length() - 4) : id;
                            fileName = title + " (" + shortId + ")";
                        }
                        usedPaths.add(folder.toLowerCase() + "/" + fileName.toLowerCase());
                        if (!n.optBoolean("dirty", true)) continue;
                        fileName = fileName + ".md";
                        Uri dir = ensureDirCached(treeUri, folder, dirCache);
                        Map<String, Uri> files = fileCache.get(dir);
                        if (files == null) {
                            files = listChildren(treeUri, dir, false);
                            fileCache.put(dir, files);
                        }
                        Uri file = files.get(fileName);
                        if (file == null) {
                            file = DocumentsContract.createDocument(getContentResolver(), dir, "text/markdown", fileName);
                            if (file != null) files.put(fileName, file);
                        }
                        if (file != null) {
                            writeTextFile(file, n.optString("source", ""));
                            count++;
                        }
                    }
                    final int saved = count;
                    if (notify) {
                        runOnUiThread(() -> web.evaluateJavascript(
                            "window.__onNotesSynced&&window.__onNotesSynced({ok:true,count:" + saved + "})", null));
                    }
                } catch (Exception e) {
                    if (notify) {
                        runOnUiThread(() -> web.evaluateJavascript(
                            "window.__onNotesSynced&&window.__onNotesSynced({ok:false,error:'sync_failed'})", null));
                    }
                }
            });
        }

        @JavascriptInterface
        public String aiConfig() {
            JSONObject o = new JSONObject();
            try {
                JSONObject c = readConfig();
                String key = c == null ? "" : c.optString("apiKey", "");
                String baseUrl = c == null ? "" : c.optString("baseUrl", "");
                String model = c == null ? "" : c.optString("model", "");
                o.put("hasKey", !key.isEmpty());
                o.put("provider", c == null ? "openai" : c.optString("provider", "openai"));
                o.put("baseUrl", baseUrl);
                o.put("model", model);
                o.put("configured", !key.isEmpty() && !baseUrl.isEmpty() && !model.isEmpty());
            } catch (Exception e) {
                try {
                    o.put("hasKey", false);
                    o.put("configured", false);
                    o.put("provider", "openai");
                    o.put("baseUrl", "");
                    o.put("model", "");
                } catch (Exception ignored) {}
            }
            return o.toString();
        }

        @JavascriptInterface
        public String aiSaveConfig(String json) {
            try {
                JSONObject in = new JSONObject(json == null ? "{}" : json);
                String provider = in.optString("provider", "openai");
                if (!"openai".equals(provider) && !"compatible".equals(provider)) provider = "openai";
                String baseUrl = in.optString("baseUrl", "").trim();
                while (baseUrl.endsWith("/")) baseUrl = baseUrl.substring(0, baseUrl.length() - 1);
                String model = in.optString("model", "").trim();
                String key = in.optString("apiKey", "").trim();

                if (baseUrl.isEmpty() || baseUrl.length() > 300 || !baseUrl.startsWith("https://") || hostOf(baseUrl).isEmpty()) {
                    return "{\"ok\":false,\"error\":\"invalid_url\"}";
                }
                if (model.isEmpty() || model.length() > 120) return "{\"ok\":false,\"error\":\"invalid_model\"}";
                if (key.indexOf('\n') >= 0 || key.indexOf('\r') >= 0 || key.length() > 512) return "{\"ok\":false,\"error\":\"invalid_key\"}";

                JSONObject old = readConfig();
                String oldKey = old == null ? "" : old.optString("apiKey", "");
                String oldHost = old == null ? "" : hostOf(old.optString("baseUrl", ""));
                if (key.isEmpty()) {
                    // Keep the stored key only when it belongs to the same server host.
                    if (oldKey.isEmpty() || !oldHost.equalsIgnoreCase(hostOf(baseUrl))) {
                        return "{\"ok\":false,\"error\":\"key_required\"}";
                    }
                    key = oldKey;
                }
                JSONObject cfg = new JSONObject();
                cfg.put("v", 1);
                cfg.put("provider", provider);
                cfg.put("baseUrl", baseUrl);
                cfg.put("model", model);
                cfg.put("apiKey", key);
                if (!SecureStore.save(MainActivity.this, cfg.toString())) return "{\"ok\":false,\"error\":\"store_failed\"}";
                return "{\"ok\":true}";
            } catch (Exception e) {
                return "{\"ok\":false,\"error\":\"invalid\"}";
            }
        }

        @JavascriptInterface
        public String aiClearKey() {
            SecureStore.clear(MainActivity.this);
            return "{\"ok\":true}";
        }

        @JavascriptInterface
        public void aiRequest(final int reqId, final String method, final String url, final String headersJson, final String body, final String apiKey) {
            String key = apiKey == null ? "" : apiKey.trim();
            if (key.isEmpty()) {
                JSONObject c = readConfig();
                String stored = c == null ? "" : c.optString("apiKey", "");
                if (stored.isEmpty()) {
                    ai.fail(reqId, "no_key");
                    return;
                }
                String allowedHost = hostOf(c.optString("baseUrl", ""));
                if (allowedHost.isEmpty() || !allowedHost.equalsIgnoreCase(hostOf(url))) {
                    ai.fail(reqId, "key_scope");
                    return;
                }
                key = stored;
            }
            ai.request(reqId, method, url, headersJson, body, key);
        }

        @JavascriptInterface
        public void aiCancel(final int reqId) {
            ai.cancel(reqId);
        }

        @JavascriptInterface
        public void setBars(final boolean dark) {
            runOnUiThread(() -> {
                int bg = Color.parseColor(dark ? "#1E1E1E" : "#F2F1EE");
                getWindow().setStatusBarColor(bg);
                getWindow().setNavigationBarColor(bg);
                getWindow().getDecorView().setBackgroundColor(bg);
                web.setBackgroundColor(bg);
                int flags = getWindow().getDecorView().getSystemUiVisibility();
                if (Build.VERSION.SDK_INT >= 23) {
                    if (dark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                }
                if (Build.VERSION.SDK_INT >= 26) {
                    if (dark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    else flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
                getWindow().getDecorView().setSystemUiVisibility(flags);
            });
        }
    }
}

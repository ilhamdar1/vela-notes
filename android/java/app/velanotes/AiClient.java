package app.velanotes;

import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.SSLException;

/**
 * Executes AI provider HTTP calls off the UI thread. The API key is attached here,
 * never logged and never returned to JavaScript.
 */
final class AiClient {
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 90000;
    private static final int MAX_REQUEST_BYTES = 2 * 1024 * 1024;
    private static final int MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

    private final WebView web;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService pool = Executors.newFixedThreadPool(4);
    private final ConcurrentHashMap<Integer, HttpURLConnection> active = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Integer, Boolean> cancelled = new ConcurrentHashMap<>();

    AiClient(WebView web) {
        this.web = web;
    }

    void cancel(int reqId) {
        cancelled.put(reqId, Boolean.TRUE);
        HttpURLConnection c = active.remove(reqId);
        if (c != null) {
            try { c.disconnect(); } catch (Exception ignored) {}
        }
    }

    void cancelAll() {
        for (Integer id : new ArrayList<>(active.keySet())) cancel(id);
    }

    void fail(int reqId, String error) {
        deliver(reqId, 0, "", error, "");
    }

    void shutdown() {
        cancelAll();
        pool.shutdownNow();
    }

    void request(final int reqId, final String method, final String urlStr, final String headersJson,
                 final String body, final String apiKey) {
        pool.execute(() -> {
            int status = 0;
            String resp = "";
            String err = "";
            String msg = "";
            HttpURLConnection c = null;
            try {
                if (cancelled.containsKey(reqId)) {
                    err = "cancelled";
                } else if (urlStr == null || !urlStr.startsWith("https://")) {
                    err = "insecure_url";
                } else if (body != null && body.getBytes("UTF-8").length > MAX_REQUEST_BYTES) {
                    err = "too_large";
                } else {
                    URL u = new URL(urlStr);
                    c = (HttpURLConnection) u.openConnection();
                    active.put(reqId, c);
                    if (cancelled.containsKey(reqId)) {
                        err = "cancelled";
                    } else {
                        String m = (method == null || method.isEmpty()) ? "GET" : method.toUpperCase();
                        c.setRequestMethod(m);
                        c.setConnectTimeout(CONNECT_TIMEOUT_MS);
                        c.setReadTimeout(READ_TIMEOUT_MS);
                        c.setUseCaches(false);
                        c.setInstanceFollowRedirects(false);
                        c.setRequestProperty("Accept", "application/json");
                        c.setRequestProperty("User-Agent", "VelaNotes/1.0 (Android)");
                        if (headersJson != null && !headersJson.isEmpty()) {
                            JSONObject h = new JSONObject(headersJson);
                            Iterator<String> it = h.keys();
                            while (it.hasNext()) {
                                String k = it.next();
                                if (k == null || k.trim().isEmpty()) continue;
                                if ("authorization".equalsIgnoreCase(k)) continue;
                                if ("host".equalsIgnoreCase(k) || "content-length".equalsIgnoreCase(k)) continue;
                                c.setRequestProperty(k, h.optString(k, ""));
                            }
                        }
                        if (apiKey != null && !apiKey.isEmpty()) {
                            c.setRequestProperty("Authorization", "Bearer " + apiKey);
                        }
                        if (body != null && !body.isEmpty() && !"GET".equals(m)) {
                            byte[] bytes = body.getBytes("UTF-8");
                            c.setDoOutput(true);
                            c.setFixedLengthStreamingMode(bytes.length);
                            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                            OutputStream os = c.getOutputStream();
                            os.write(bytes);
                            os.flush();
                            os.close();
                        }
                        status = c.getResponseCode();
                        InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                        resp = readAll(in);
                        if (cancelled.containsKey(reqId)) err = "cancelled";
                    }
                }
            } catch (Exception e) {
                if (cancelled.containsKey(reqId)) {
                    err = "cancelled";
                } else {
                    err = classify(e);
                    String em = e.getMessage();
                    msg = em == null ? e.getClass().getSimpleName() : em;
                    if (msg.length() > 200) msg = msg.substring(0, 200);
                }
            } finally {
                active.remove(reqId);
                cancelled.remove(reqId);
                if (c != null) {
                    try { c.disconnect(); } catch (Exception ignored) {}
                }
            }
            deliver(reqId, status, resp, err, msg);
        });
    }

    private static boolean okStatus(int status) {
        return status >= 200 && status < 300;
    }

    private void deliver(int reqId, int status, String body, String err, String msg) {
        JSONObject o = new JSONObject();
        try {
            if (err == null || err.isEmpty() || "cancelled".equals(err)) {
                if ("cancelled".equals(err)) {
                    o.put("ok", false);
                    o.put("status", 0);
                    o.put("error", "cancelled");
                } else if (okStatus(status)) {
                    o.put("ok", true);
                    o.put("status", status);
                    o.put("body", body == null ? "" : body);
                } else {
                    o.put("ok", false);
                    o.put("status", status);
                    o.put("error", "http");
                    o.put("body", body == null ? "" : body);
                }
            } else {
                o.put("ok", false);
                o.put("status", 0);
                o.put("error", err);
                o.put("message", msg == null ? "" : msg);
            }
        } catch (Exception ignored) {}
        final String js = "window.__aiNative&&window.__aiNative(" + reqId + "," + JSONObject.quote(o.toString()) + ")";
        main.post(() -> {
            try { web.evaluateJavascript(js, null); } catch (Exception ignored) {}
        });
    }

    private static String classify(Exception e) {
        if (e instanceof SocketTimeoutException) return "timeout";
        if (e instanceof SSLException) return "tls";
        if (e instanceof java.net.MalformedURLException) return "invalid_url";
        return "network";
    }

    private static String readAll(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n, total = 0;
        while ((n = in.read(buf)) != -1) {
            if (total + n > MAX_RESPONSE_BYTES) {
                bos.write(buf, 0, MAX_RESPONSE_BYTES - total);
                break;
            }
            bos.write(buf, 0, n);
            total += n;
        }
        in.close();
        return new String(bos.toByteArray(), "UTF-8");
    }
}

package com.evisruiz.mymcampo;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.Settings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

@CapacitorPlugin(name = "MymNative")
public class MymNativePlugin extends Plugin {
    private static final String PREFERENCES = "mym-update";
    private static final String PENDING_VERSION = "pending-version";
    private static final long MAX_APK_BYTES = 150L * 1024 * 1024;
    private final Object exportLock = new Object();
    private boolean exportActive;
    private boolean updateActive;
    private boolean printActive;

    private File exportFile() {
        return new File(getContext().getCacheDir(), "mym-export.json");
    }

    @PluginMethod
    public void beginExport(PluginCall call) {
        synchronized (exportLock) {
            if (exportActive) {
                call.reject("Ya hay una exportación en curso.");
                return;
            }
            try (FileOutputStream out = new FileOutputStream(exportFile(), false)) {
                exportActive = true;
                call.resolve();
            } catch (Exception error) {
                call.reject("No se pudo preparar la exportación JSON.", error);
            }
        }
    }

    @PluginMethod
    public void appendExport(PluginCall call) {
        String text = call.getString("text");
        synchronized (exportLock) {
            if (!exportActive || text == null) {
                call.reject("La exportación JSON no está preparada.");
                return;
            }
            try (FileOutputStream out = new FileOutputStream(exportFile(), true)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
                call.resolve();
            } catch (Exception error) {
                call.reject("No se pudo preparar el archivo JSON.", error);
            }
        }
    }

    @PluginMethod
    public void cancelExport(PluginCall call) {
        synchronized (exportLock) {
            exportActive = false;
            if (exportFile().exists() && !exportFile().delete()) {
                call.reject("No se pudo borrar el archivo temporal de exportación.");
                return;
            }
            call.resolve();
        }
    }

    @PluginMethod
    public void saveExport(PluginCall call) {
        String name = call.getString("name");
        synchronized (exportLock) {
            if (!exportActive || name == null || !name.matches("[A-Za-z0-9._-]+\\.json")) {
                call.reject("La exportación JSON no es válida.");
                return;
            }
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(call, intent, "saveExportResult");
    }

    @ActivityCallback
    private void saveExportResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        new Thread(() -> {
            try {
                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null ||
                    result.getData().getData() == null) {
                    call.reject("Se canceló la exportación JSON.");
                    return;
                }
                Uri destination = result.getData().getData();
                try (InputStream input = new FileInputStream(exportFile());
                     OutputStream output = getContext().getContentResolver().openOutputStream(destination, "w")) {
                    if (output == null) throw new IllegalStateException("El destino no permite guardar el archivo.");
                    byte[] buffer = new byte[65536];
                    int count;
                    while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                    output.flush();
                }
                call.resolve();
            } catch (Exception error) {
                call.reject("No se pudo guardar el archivo JSON.", error);
            } finally {
                synchronized (exportLock) {
                    exportActive = false;
                    if (exportFile().exists() && !exportFile().delete()) {
                        android.util.Log.e("MymNative", "No se pudo borrar el archivo temporal de exportación.");
                    }
                }
            }
        }).start();
    }

    private long versionCode(PackageInfo info) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
    }

    @SuppressWarnings("deprecation")
    private Signature[] signatures(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
        }
        return info.signatures;
    }

    private int signatureFlags() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    }

    @PluginMethod
    public void printReport(PluginCall call) {
        String html = call.getString("html");
        if (html == null || html.isEmpty()) {
            call.reject("El reporte está vacío.");
            return;
        }
        synchronized (this) {
            if (printActive) {
                call.reject("Ya hay un reporte abierto para guardar.");
                return;
            }
            printActive = true;
        }
        getActivity().runOnUiThread(() -> {
            WebView webView = new WebView(getActivity());
            Handler handler = new Handler(Looper.getMainLooper());
            webView.getSettings().setJavaScriptEnabled(true);
            webView.setWebViewClient(new WebViewClient() {
                private boolean started;
                @Override
                public void onPageFinished(WebView view, String url) {
                    if (started) return;
                    started = true;
                    long deadline = android.os.SystemClock.elapsedRealtime() + 20000;
                    Runnable check = new Runnable() {
                        @Override public void run() {
                            view.evaluateJavascript("(function(){const i=Array.from(document.images);return i.some(x=>!x.complete)?'waiting':i.some(x=>!x.naturalWidth)?'error':'ready'})()", result -> {
                                if ("\"waiting\"".equals(result) && android.os.SystemClock.elapsedRealtime() < deadline) {
                                    handler.postDelayed(this, 250);
                                    return;
                                }
                                if (!"\"ready\"".equals(result)) {
                                    view.destroy();
                                    synchronized (MymNativePlugin.this) { printActive = false; }
                                    call.reject("No se pudieron cargar las imágenes del reporte. Revisa tu conexión.");
                                    return;
                                }
                                try {
                                    PrintManager manager = (PrintManager) getActivity().getSystemService(Activity.PRINT_SERVICE);
                                    if (manager == null) throw new IllegalStateException("No está disponible la impresión de Android.");
                                    PrintDocumentAdapter delegate = view.createPrintDocumentAdapter("Malezas");
                                    PrintDocumentAdapter adapter = new PrintDocumentAdapter() {
                                        @Override public void onStart() { delegate.onStart(); }
                                        @Override public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                                                CancellationSignal cancellationSignal, LayoutResultCallback callback, Bundle extras) {
                                            delegate.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras);
                                        }
                                        @Override public void onWrite(android.print.PageRange[] pages, ParcelFileDescriptor destination,
                                                CancellationSignal cancellationSignal, WriteResultCallback callback) {
                                            delegate.onWrite(pages, destination, cancellationSignal, callback);
                                        }
                                        @Override public void onFinish() {
                                            delegate.onFinish();
                                            view.destroy();
                                            synchronized (MymNativePlugin.this) { printActive = false; }
                                        }
                                    };
                                    manager.print("Reporte Malezas", adapter, null);
                                    call.resolve();
                                } catch (Exception error) {
                                    view.destroy();
                                    synchronized (MymNativePlugin.this) { printActive = false; }
                                    call.reject("No se pudo abrir la opción para guardar el PDF.", error);
                                }
                            });
                        }
                    };
                    check.run();
                }
            });
            webView.loadDataWithBaseURL("https://localhost/", html, "text/html", "UTF-8", null);
        });
    }

    @PluginMethod
    public void getVersion(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            long version = versionCode(info);
            long pending = getContext().getSharedPreferences(PREFERENCES, 0).getLong(PENDING_VERSION, 0);
            boolean installed = pending > 0 && version >= pending;
            if (installed) getContext().getSharedPreferences(PREFERENCES, 0).edit().remove(PENDING_VERSION).apply();
            JSObject result = new JSObject();
            result.put("versionCode", version);
            result.put("versionName", info.versionName);
            result.put("updateInstalled", installed);
            result.put("updatePending", pending > version);
            call.resolve(result);
        } catch (PackageManager.NameNotFoundException error) {
            call.reject("No se pudo consultar la versión instalada.", error);
        }
    }

    @PluginMethod
    public void installUpdate(PluginCall call) {
        Integer target = call.getInt("versionCode");
        String url = call.getString("url");
        if (target == null || target < 1 || url == null ||
            !url.equals("https://github.com/EvisRuiz6/mym-campo/releases/download/android-v" + target + "/MyM-Campo.apk")) {
            call.reject("El enlace de actualización no es válido.");
            return;
        }
        synchronized (this) {
            if (updateActive) {
                call.reject("Ya hay una actualización en curso.");
                return;
            }
            updateActive = true;
        }
        new Thread(() -> {
            HttpURLConnection connection = null;
            File part = null;
            try {
                PackageManager manager = getContext().getPackageManager();
                PackageInfo installed = manager.getPackageInfo(getContext().getPackageName(), signatureFlags());
                if (target <= versionCode(installed)) throw new IllegalArgumentException("La versión instalada ya está actualizada.");
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !manager.canRequestPackageInstalls()) {
                    Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
                    getActivity().runOnUiThread(() -> getActivity().startActivity(settings));
                    throw new IllegalStateException("Permite instalar aplicaciones desde MyM Campo y vuelve a intentar.");
                }
                File directory = new File(getContext().getCacheDir(), "updates");
                if (!directory.exists() && !directory.mkdirs()) throw new IllegalStateException("No se pudo preparar la descarga.");
                part = new File(directory, "update.part.apk");
                File apk = new File(directory, "update.apk");
                connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(30000);
                connection.setInstanceFollowRedirects(true);
                if (connection.getResponseCode() != 200) throw new IllegalStateException("El servidor no entregó la actualización.");
                long total = connection.getContentLengthLong();
                if (total > MAX_APK_BYTES) throw new IllegalStateException("La actualización es demasiado grande.");
                long downloaded = 0;
                try (InputStream input = connection.getInputStream(); OutputStream output = new FileOutputStream(part)) {
                    byte[] buffer = new byte[65536];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        downloaded += count;
                        if (downloaded > MAX_APK_BYTES) throw new IllegalStateException("La actualización es demasiado grande.");
                        output.write(buffer, 0, count);
                        JSObject progress = new JSObject();
                        progress.put("downloaded", downloaded);
                        progress.put("total", total);
                        notifyListeners("updateProgress", progress);
                    }
                }
                if (total > 0 && downloaded != total) throw new IllegalStateException("La descarga quedó incompleta.");
                PackageInfo candidate = manager.getPackageArchiveInfo(part.getAbsolutePath(), signatureFlags());
                Signature[] currentSignatures = signatures(installed);
                Signature[] candidateSignatures = candidate == null ? null : signatures(candidate);
                if (candidate == null || !getContext().getPackageName().equals(candidate.packageName) ||
                    versionCode(candidate) != target || currentSignatures == null || currentSignatures.length != 1 ||
                    candidateSignatures == null || candidateSignatures.length != 1 ||
                    !Arrays.equals(currentSignatures[0].toByteArray(), candidateSignatures[0].toByteArray())) {
                    throw new IllegalStateException("La APK no coincide con la aplicación instalada o su firma.");
                }
                if (apk.exists() && !apk.delete()) throw new IllegalStateException("No se pudo reemplazar la descarga anterior.");
                if (!part.renameTo(apk)) throw new IllegalStateException("No se pudo preparar la instalación.");
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".updates", apk);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getContext().getSharedPreferences(PREFERENCES, 0).edit().putLong(PENDING_VERSION, target).apply();
                getActivity().runOnUiThread(() -> {
                    try {
                        getActivity().startActivity(intent);
                        call.resolve();
                    } catch (Exception error) {
                        getContext().getSharedPreferences(PREFERENCES, 0).edit().remove(PENDING_VERSION).apply();
                        call.reject("No se pudo abrir el instalador de Android.", error);
                    }
                });
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "No se pudo preparar la actualización." : error.getMessage(), error);
            } finally {
                if (connection != null) connection.disconnect();
                if (part != null && part.exists() && !part.delete()) {
                    android.util.Log.e("MymNative", "No se pudo borrar la descarga incompleta.");
                }
                synchronized (this) { updateActive = false; }
            }
        }).start();
    }
}

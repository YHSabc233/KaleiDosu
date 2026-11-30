package top.yhs233.kaleidosu;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.widget.AdapterView;
import android.widget.ListView;
import android.widget.TextView;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String BASE = "https://" + HOST + "/";
    private static final int REQ_FILE = 1001;
    private static final int REQ_PERM = 1002;

    private WebView web;
    private FrameLayout root;
    private ValueCallback<Uri[]> filePathCallback;

    // 自定义 .osz 选择器：等权限回来后再打开
    private boolean pendingOszPicker = false;
    private boolean pendingAudioPicker = false;

    // 网页全屏（requestFullscreen）相关
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;

    // 应用内 .osz 选择器
    private AlertDialog pickerDialog;
    private File pickerDir;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF0E0E14);

        web = new WebView(this);
        web.setBackgroundColor(0xFF0E0E14);
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setAllowUniversalAccessFromFileURLs(true);
        WebView.setWebContentsDebuggingEnabled(true);

        web.setWebViewClient(new LocalClient());
        showPermissionNoticeIfNeeded();
        web.setWebChromeClient(new ChromeClient());
        web.loadUrl(BASE + "index.html");
    }

    // 首次启动（每个版本一次）说明权限用途
    private void showPermissionNoticeIfNeeded() {
        final SharedPreferences sp = getSharedPreferences("notice", MODE_PRIVATE);
        String vn;
        try {
            vn = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            vn = "unknown";
        }
        if (vn.equals(sp.getString("permNotice", ""))) return;
        sp.edit().putString("permNotice", vn).apply();

        new AlertDialog.Builder(this)
                .setTitle("权限说明")
                .setMessage("本应用只申请 2 项权限：\n\n"
                        + "· 网络 —— 搜索、下载谱面，加载页面依赖的脚本\n"
                        + "· 读取手机存储 —— 浏览并打开手机里的 .osz 谱面\n\n"
                        + "不申请相机、麦克风、位置、通讯录、日历、短信等权限，"
                        + "不读取设备标识，不收集个人信息。\n\n"
                        + "你可以随时在系统设置里撤回授权，撤回后仍可用系统文件选择器导入谱面。")
                .setPositiveButton("知道了", null)
                .setNeutralButton("逐项说明", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int w) {
                        showPermissionDetail();
                    }
                })
                .show();
    }

    private void showPermissionDetail() {
        new AlertDialog.Builder(this)
                .setTitle("权限逐项说明")
                .setMessage("网络（INTERNET）\n"
                        + "用途：调用谱面搜索接口、从第三方镜像下载 .osz、加载 CDN 上的渲染库。\n"
                        + "说明：只发起请求，不上传你的谱面、搜索词或设置。\n\n"
                        + "读取手机存储（Android 12 及以下 READ_EXTERNAL_STORAGE；Android 11 及以上「所有文件访问」）\n"
                        + "用途：内置选择器列出手机里的谱面目录，读取你点选的 .osz 文件。\n"
                        + "说明：只读，不修改、不删除任何文件；也可以完全不用它，改用系统文件选择器。\n\n"
                        + "没有申请的权限\n"
                        + "相机、麦克风、位置、通讯录、通话记录、短信、日历、身体传感器、设备标识（IMEI / Android ID 等）。\n"
                        + "页面若请求摄像头或麦克风，会被直接拒绝。\n\n"
                        + "数据存放\n"
                        + "设置与谱面缓存在应用私有目录，可在应用内「存储管理」清除，卸载即删除。\n"
                        + "若系统开启了应用数据备份，上述数据可能随备份上传到你的云端账号，可在系统设置里关闭。")
                .setPositiveButton("关闭", null)
                .show();
    }

    private String mimeOf(String name) {
        String n = name.toLowerCase();
        if (n.endsWith(".html") || n.endsWith(".htm")) return "text/html";
        if (n.endsWith(".js")) return "application/javascript";
        if (n.endsWith(".json")) return "application/json";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".wav")) return "audio/wav";
        if (n.endsWith(".mp3")) return "audio/mpeg";
        if (n.endsWith(".ogg")) return "audio/ogg";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".gif")) return "image/gif";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".mp4")) return "video/mp4";
        if (n.endsWith(".webm")) return "video/webm";
        if (n.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }

    private static final String CDN_HOST = "cdnjs.cloudflare.com";
    // 页面的第三方依赖：CDN 上的文件名 → assets 里的同名文件（断网也能跑）
    private static final String[] CDN_LIBS = { "pixi.min.js", "jszip.min.js" };

    private WebResourceResponse fromAssets(String name) {
        Map<String, String> headers = new HashMap<String, String>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-cache");
        try {
            InputStream in = getAssets().open(name);
            return new WebResourceResponse(mimeOf(name), "UTF-8", 200, "OK", headers, in);
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", headers,
                    new ByteArrayInputStream("Not Found".getBytes()));
        }
    }

    // 把本地域名与外部 CDN 都映射进 assets，页面无需联网即可完整运行
    private WebResourceResponse resolve(String url) {
        Uri u = Uri.parse(url);
        if (u == null) return null;
        if (HOST.equals(u.getHost())) {
            String name = u.getPath();
            while (name != null && name.startsWith("/")) name = name.substring(1);
            if (name == null || name.isEmpty()) name = "index.html";
            if (name.contains("..")) return null;
            return fromAssets(name);
        }
        if (CDN_HOST.equals(u.getHost()) && u.getPath() != null) {
            for (String lib : CDN_LIBS) {
                if (u.getPath().endsWith(lib)) return fromAssets(lib);
            }
        }
        return null;
    }

    private class LocalClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u == null) return super.shouldInterceptRequest(view, request);
            WebResourceResponse r = resolve(u.toString());
            return r != null ? r : super.shouldInterceptRequest(view, request);
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
            WebResourceResponse r = resolve(url);
            return r != null ? r : super.shouldInterceptRequest(view, url);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u == null) return false;
            if (HOST.equals(u.getHost())) return false;
            String scheme = u.getScheme();
            if ("http".equals(scheme) || "https".equals(scheme)) {
                // 外部链接交给系统浏览器，不在播放器内跳走
                try {
                    view.getContext().startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) { }
                return true;
            }
            return false;
        }
    }

    private class ChromeClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (filePathCallback != null) filePathCallback.onReceiveValue(null);
            filePathCallback = callback;

            boolean wantAudio = false;
            String[] accepts = params != null ? params.getAcceptTypes() : null;
            if (accepts != null) {
                for (String a : accepts) {
                    if (a != null && a.toLowerCase().contains("audio")) { wantAudio = true; break; }
                }
            }

            if (wantAudio) {
                // 自定义打击音：沿用系统选择器，只筛音频
                if (hasStoragePermission()) openSystemPicker("audio/*");
                else { pendingAudioPicker = true; requestStoragePermission(); }
            } else {
                // 导入 .osz：直接用应用内的文件浏览器，只列 .osz / .zip
                if (hasStoragePermission()) openOszPicker();
                else { pendingOszPicker = true; requestStoragePermission(); }
            }
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            // 页面不需要摄像头/麦克风；一律拒绝，避免被任何代码误用
            request.deny();
        }

        // 网页 requestFullscreen() 会被 WebView 转交到这里；不实现则 WebView 直接回“不支持”
        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (customView != null) {
                callback.onCustomViewHidden();
                return;
            }
            customView = view;
            customViewCallback = callback;
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    Gravity.CENTER);
            root.addView(view, lp);
            web.setVisibility(View.GONE);
            hideSystemBars();
        }

        @Override
        public void onHideCustomView() {
            if (customView == null) return;
            root.removeView(customView);
            customView = null;
            customViewCallback = null;
            web.setVisibility(View.VISIBLE);
            showSystemBars();
        }
    }

    // ===== 存储权限 =====

    private boolean hasStoragePermission() {
        if (Build.VERSION.SDK_INT >= 30) {
            return Environment.isExternalStorageManager();
        }
        if (Build.VERSION.SDK_INT >= 23) {
            return checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE)
                    == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    private void requestStoragePermission() {
        if (Build.VERSION.SDK_INT >= 30) {
            // Android 11+ 读任意目录需要“所有文件访问”权限，跳系统设置页
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                        Uri.parse("package:" + getPackageName()));
                startActivity(i);
            } catch (Exception e) {
                try {
                    startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                } catch (Exception ignored) {
                    Toast.makeText(this, "无法打开权限设置，已改用系统选择器", Toast.LENGTH_LONG).show();
                    fallbackToSystemPicker();
                }
            }
        } else if (Build.VERSION.SDK_INT >= 23) {
            requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, REQ_PERM);
        }
    }

    private void fallbackToSystemPicker() {
        boolean audio = pendingAudioPicker;
        pendingOszPicker = false;
        pendingAudioPicker = false;
        openSystemPicker(audio ? "audio/*" : "*/*");
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_PERM) {
            boolean ok = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (!ok) {
                fallbackToSystemPicker();
                return;
            }
            if (pendingOszPicker) { pendingOszPicker = false; openOszPicker(); }
            else if (pendingAudioPicker) { pendingAudioPicker = false; openSystemPicker("audio/*"); }
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        // 从“所有文件访问”设置页返回
        if ((pendingOszPicker || pendingAudioPicker) && hasStoragePermission()) {
            if (pendingOszPicker) { pendingOszPicker = false; openOszPicker(); }
            if (pendingAudioPicker) { pendingAudioPicker = false; openSystemPicker("audio/*"); }
        } else if (pendingOszPicker || pendingAudioPicker) {
            // 用户没给权限：退回系统选择器，别把流程卡死
            if (Build.VERSION.SDK_INT >= 30) fallbackToSystemPicker();
        }
    }

    // ===== 应用内 .osz 文件选择器 =====

    private static final Comparator<File> BY_NAME = new Comparator<File>() {
        @Override
        public int compare(File a, File b) {
            return a.getName().compareToIgnoreCase(b.getName());
        }
    };

    private void openOszPicker() {
        File start = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        if (start == null || !start.exists()) start = new File("/storage/emulated/0");
        // 读不到（比如 Android 10 分区存储或权限没真正生效）就退回系统选择器
        if (!start.exists() || !start.canRead() || start.listFiles() == null) {
            fallbackToSystemPicker();
            return;
        }
        showDir(start);
    }

    private void showDir(final File dir) {
        dismissPicker();
        pickerDir = dir;

        File[] all = dir.listFiles();
        ArrayList<File> dirs = new ArrayList<File>();
        ArrayList<File> maps = new ArrayList<File>();
        if (all != null) {
            for (File f : all) {
                if (f.getName().startsWith(".")) continue;
                if (f.isDirectory()) {
                    dirs.add(f);
                } else {
                    String n = f.getName().toLowerCase();
                    if (n.endsWith(".osz") || n.endsWith(".zip")) maps.add(f);
                }
            }
        }
        Collections.sort(dirs, BY_NAME);
        Collections.sort(maps, BY_NAME);

        final ArrayList<PickerAdapter.Entry> entries = new ArrayList<PickerAdapter.Entry>();
        File parent = dir.getParentFile();
        if (parent != null && parent.exists()) {
            entries.add(new PickerAdapter.Entry(parent, PickerAdapter.UP,
                    "上一级", "返回上级目录", ""));
        }
        for (File d : dirs) {
            entries.add(new PickerAdapter.Entry(d, PickerAdapter.FOLDER,
                    d.getName(), folderSub(d), ""));
        }
        for (File f : maps) {
            entries.add(new PickerAdapter.Entry(f, PickerAdapter.MAP,
                    f.getName(), friendlyDate(f.lastModified()) + " · 可直接导入",
                    readableSize(f.length())));
        }

        View v = getLayoutInflater().inflate(R.layout.osz_picker, null);
        ((TextView) v.findViewById(R.id.pkPath)).setText(displayPath(dir));
        ((FrameLayout) v.findViewById(R.id.pkLogoBox)).setBackgroundDrawable(pickerBox(27, true));
        ((FrameLayout) v.findViewById(R.id.pkEmptyIconBox)).setBackgroundDrawable(pickerBox(52, false));

        final ListView list = (ListView) v.findViewById(R.id.pkList);
        if (entries.isEmpty()) {
            list.setVisibility(View.GONE);
            v.findViewById(R.id.pkEmpty).setVisibility(View.VISIBLE);
        } else {
            final PickerAdapter adapter = new PickerAdapter(this, entries);
            list.setAdapter(adapter);
            list.setOnItemClickListener(new AdapterView.OnItemClickListener() {
                @Override
                public void onItemClick(AdapterView<?> parent, View view, int position, long id) {
                    PickerAdapter.Entry e = (PickerAdapter.Entry) adapter.getItem(position);
                    if (e.type == PickerAdapter.MAP) {
                        dismissPicker();
                        deliverFile(e.file);
                    } else if (e.file.canRead()) {
                        showDir(e.file);
                    } else {
                        Toast.makeText(MainActivity.this, "没有权限读取这个文件夹", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }

        View.OnClickListener close = new View.OnClickListener() {
            @Override public void onClick(View v) { dismissPicker(); cancelPick(); }
        };
        v.findViewById(R.id.pkClose).setOnClickListener(close);
        v.findViewById(R.id.pkCancel).setOnClickListener(close);

        pickerDialog = new AlertDialog.Builder(MainActivity.this).setView(v).create();
        if (pickerDialog.getWindow() != null) {
            pickerDialog.getWindow().setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        }
        pickerDialog.setOnCancelListener(new DialogInterface.OnCancelListener() {
            @Override public void onCancel(DialogInterface dialog) { pickerDialog = null; cancelPick(); }
        });
        pickerDialog.show();
    }

    private GradientDrawable pickerBox(int sizeDp, boolean strong) {
        GradientDrawable gd = new GradientDrawable();
        gd.setShape(GradientDrawable.RECTANGLE);
        gd.setCornerRadius(sizeDp * getResources().getDisplayMetrics().density / 3f);
        gd.setColor(Color.parseColor(strong ? "#CC93316C" : "#14FF66AA"));
        gd.setStroke(1, Color.parseColor(strong ? "#66FF66AA" : "#3AFF66AA"));
        return gd;
    }

    private String folderSub(File d) {
        try {
            File[] kids = d.listFiles();
            if (kids == null) return "文件夹";
            int n = 0;
            for (File k : kids) if (!k.getName().startsWith(".")) n++;
            return "文件夹 · " + n + " 项";
        } catch (Exception e) {
            return "文件夹";
        }
    }

    private String friendlyDate(long ms) {
        java.util.Calendar t = java.util.Calendar.getInstance();
        t.setTimeInMillis(ms);
        String hm = String.format(java.util.Locale.CHINA, "%02d:%02d",
                t.get(java.util.Calendar.HOUR_OF_DAY), t.get(java.util.Calendar.MINUTE));
        java.util.Calendar now = java.util.Calendar.getInstance();
        if (now.get(java.util.Calendar.YEAR) == t.get(java.util.Calendar.YEAR)
                && now.get(java.util.Calendar.DAY_OF_YEAR) == t.get(java.util.Calendar.DAY_OF_YEAR)) {
            return "今天 " + hm;
        }
        now.add(java.util.Calendar.DAY_OF_YEAR, -1);
        if (now.get(java.util.Calendar.YEAR) == t.get(java.util.Calendar.YEAR)
                && now.get(java.util.Calendar.DAY_OF_YEAR) == t.get(java.util.Calendar.DAY_OF_YEAR)) {
            return "昨天 " + hm;
        }
        return String.format(java.util.Locale.CHINA, "%d-%d %s",
                t.get(java.util.Calendar.MONTH) + 1, t.get(java.util.Calendar.DAY_OF_MONTH), hm);
    }

    private void dismissPicker() {
        if (pickerDialog != null) {
            try { pickerDialog.dismiss(); } catch (Exception ignored) { }
            pickerDialog = null;
        }
    }

    private String displayPath(File dir) {
        String p = dir.getAbsolutePath();
        String root = Environment.getExternalStorageDirectory().getAbsolutePath();
        if (p.startsWith(root)) {
            String rest = p.substring(root.length());
            if (rest.isEmpty()) return "内部存储";
            if (rest.startsWith("/")) rest = rest.substring(1);
            return "内部存储 / " + rest;
        }
        return p;
    }

    private String readableSize(long bytes) {
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return String.format(java.util.Locale.US, "%.1f KB", bytes / 1024.0);
        return String.format(java.util.Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0));
    }

    private void deliverFile(File f) {
        dismissPicker();
        if (filePathCallback == null) return;
        filePathCallback.onReceiveValue(new Uri[]{LocalFileProvider.uriFor(f)});
        filePathCallback = null;
        pendingOszPicker = false;
        pendingAudioPicker = false;
    }

    private void cancelPick() {
        dismissPicker();
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        pendingOszPicker = false;
        pendingAudioPicker = false;
    }

    private void openSystemPicker(String mime) {
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime);
        try {
            startActivityForResult(Intent.createChooser(intent, "选择文件"), REQ_FILE);
        } catch (Exception e) {
            cancelPick();
        }
    }

    // ===== 真·全屏：隐藏状态栏与导航栏 =====

    private void hideSystemBars() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            Bars30.hide(this);
        } else {
            w.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            w.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    private void showSystemBars() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            Bars30.show(this);
        } else {
            w.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
        }
    }

    // API 30+ 单独放一个类，低版本设备不会加载到它
    private static final class Bars30 {
        static void hide(Activity a) {
            Window w = a.getWindow();
            w.setDecorFitsSystemWindows(false);
            WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        }

        static void show(Activity a) {
            Window w = a.getWindow();
            w.setDecorFitsSystemWindows(true);
            WindowInsetsController c = w.getInsetsController();
            if (c != null) c.show(WindowInsets.Type.systemBars());
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            if (filePathCallback == null) return;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        // 导入文件选择器：子目录先退一级，根目录才关闭
        if (pickerDialog != null && pickerDialog.isShowing()) {
            File p = pickerDir != null ? pickerDir.getParentFile() : null;
            if (p != null && p.exists() && p.canRead()) {
                showDir(p);
            } else {
                dismissPicker();
                cancelPick();
            }
            return;
        }
        // 全屏状态下按返回：先退出全屏
        if (customView != null) {
            if (customViewCallback != null) customViewCallback.onCustomViewHidden();
            return;
        }
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (customView != null) {
            root.removeView(customView);
            customView = null;
        }
        if (web != null) web.destroy();
        super.onDestroy();
    }
}

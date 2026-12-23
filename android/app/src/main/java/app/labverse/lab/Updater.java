package app.labverse.lab;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Updates the app from a GitHub release. A file is handed to Android's installer only after its SHA-256 matches the
 * published one, it carries this app's package name and signing certificate, and its version is newer.
 */
@CapacitorPlugin(name = "Updater")
public class Updater extends Plugin {

    private static final String ACTION = "app.labverse.lab.INSTALL_STATUS";
    private static final long MAX_BYTES = 300L * 1024 * 1024;
    private final ExecutorService pool = Executors.newSingleThreadExecutor();
    private BroadcastReceiver receiver;
    private PluginCall installing;

    private File dir() {
        return new File(getContext().getCacheDir(), "updates");
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url", ""), sha = call.getString("sha256", "");
        if (!url.startsWith("https://github.com/") || !sha.matches("[0-9a-f]{64}")) {
            call.reject("ที่อยู่หรือค่า SHA-256 ของไฟล์ไม่ถูกต้อง");
            return;
        }
        pool.execute(() -> {
            File f = new File(dir(), "update.apk");
            try {
                clear();
                if (!dir().mkdirs() && !dir().isDirectory()) throw new IOException("สร้างที่เก็บไฟล์ชั่วคราวไม่ได้");
                String got = fetch(url, f);
                if (!got.equals(sha)) throw new IOException("ไฟล์ที่ดาวน์โหลดไม่ตรงกับค่า SHA-256 ที่ประกาศไว้");
                verify(f);
                call.resolve(new JSObject().put("path", f.getAbsolutePath()));
            } catch (Exception e) {
                clear();
                call.reject(e.getMessage() == null ? "ดาวน์โหลดไม่สำเร็จ" : e.getMessage());
            }
        });
    }

    private String fetch(String address, File to) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(30000);
        c.setRequestProperty("Accept", "application/octet-stream");
        try {
            if (c.getResponseCode() != 200) throw new IOException("เซิร์ฟเวอร์ตอบกลับ " + c.getResponseCode());
            URL end = c.getURL(); // GitHub forwards to its own file host
            if (!"https".equals(end.getProtocol()) || !(end.getHost().equals("github.com") || end.getHost().endsWith(".githubusercontent.com"))) throw new IOException("ไฟล์ไม่ได้มาจาก GitHub");
            long total = c.getContentLengthLong(), n = 0, told = 0;
            if (total > MAX_BYTES) throw new IOException("ไฟล์ใหญ่เกินไป");
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[65536];
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(to)) {
                for (int k; (k = in.read(buf)) > 0; ) {
                    if ((n += k) > MAX_BYTES) throw new IOException("ไฟล์ใหญ่เกินไป");
                    out.write(buf, 0, k);
                    md.update(buf, 0, k);
                    if (total > 0 && n - told > total / 100) {
                        told = n;
                        notifyListeners("progress", new JSObject().put("ratio", (double) n / total));
                    }
                }
            }
            StringBuilder s = new StringBuilder();
            for (byte b : md.digest()) s.append(String.format("%02x", b));
            return s.toString();
        } finally {
            c.disconnect();
        }
    }

    private void verify(File f) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        String me = getContext().getPackageName();
        int flag = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo now = pm.getPackageInfo(me, flag), next = pm.getPackageArchiveInfo(f.getAbsolutePath(), flag | PackageManager.GET_SIGNATURES);
        if (next == null || !me.equals(next.packageName)) throw new IOException("ไฟล์นี้ไม่ใช่แอป LABVERSE");
        Set<Signature> a = signers(now), b = signers(next);
        if (a.isEmpty() || !a.equals(b)) throw new IOException("ลายเซ็นของไฟล์ไม่ตรงกับแอปที่ติดตั้งอยู่");
        if (PackageInfoCompat.getLongVersionCode(next) <= PackageInfoCompat.getLongVersionCode(now)) throw new IOException("ไฟล์นี้ไม่ใช่รุ่นที่ใหม่กว่า");
    }

    @SuppressWarnings("deprecation")
    private static Set<Signature> signers(PackageInfo p) {
        // some Android 9-11 releases leave signingInfo empty for a file that is not installed; the old field has the same certificates
        Signature[] s = Build.VERSION.SDK_INT >= 28 && p.signingInfo != null ? p.signingInfo.getApkContentsSigners() : p.signatures;
        return s == null ? new HashSet<>() : new HashSet<>(Arrays.asList(s));
    }

    @PluginMethod
    public void install(PluginCall call) {
        File f = new File(dir(), "update.apk"); // only the file checked above, whatever path is asked for
        if (!f.isFile()) {
            call.reject("ไม่พบไฟล์รุ่นใหม่ ดาวน์โหลดอีกครั้ง");
            return;
        }
        if (!getContext().getPackageManager().canRequestPackageInstalls()) {
            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())));
            call.reject("อนุญาตให้ LABVERSE ติดตั้งแอปในหน้าที่เปิดขึ้น แล้วกดติดตั้งอีกครั้ง");
            return;
        }
        pool.execute(() -> {
            try {
                verify(f);
                listen();
                installing = call;
                PackageInstaller pi = getContext().getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                sp.setAppPackageName(getContext().getPackageName());
                sp.setSize(f.length());
                int id = pi.createSession(sp);
                try (PackageInstaller.Session s = pi.openSession(id)) {
                    try (InputStream in = new FileInputStream(f); OutputStream out = s.openWrite("labverse", 0, f.length())) {
                        byte[] buf = new byte[65536];
                        for (int k; (k = in.read(buf)) > 0; ) out.write(buf, 0, k);
                        s.fsync(out);
                    }
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    s.commit(PendingIntent.getBroadcast(getContext(), id, new Intent(ACTION).setPackage(getContext().getPackageName()), flags).getIntentSender());
                }
            } catch (Exception e) {
                installing = null;
                call.reject(e.getMessage() == null ? "เริ่มการติดตั้งไม่ได้" : e.getMessage());
            }
        });
    }

    private synchronized void listen() {
        if (receiver != null) return;
        receiver = new BroadcastReceiver() {
            @Override
            @SuppressWarnings("deprecation")
            public void onReceive(Context c, Intent i) {
                int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
                    if (ask != null) getActivity().startActivity(ask);
                    return;
                }
                PluginCall call = installing;
                installing = null;
                if (call == null) return;
                if (st == PackageInstaller.STATUS_SUCCESS) call.resolve();
                else call.reject(st == PackageInstaller.STATUS_FAILURE_ABORTED ? "ยกเลิกการติดตั้งแล้ว รุ่นเดิมยังใช้งานได้" : "ติดตั้งไม่สำเร็จ " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            }
        };
        ContextCompat.registerReceiver(getContext(), receiver, new IntentFilter(ACTION), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    private void clear() {
        File[] l = dir().listFiles();
        if (l != null) for (File f : l) f.delete();
    }

    /** at every start: the file of an update that has been installed is no longer needed */
    @PluginMethod
    public void cleanup(PluginCall call) {
        pool.execute(() -> {
            clear();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (receiver != null) getContext().unregisterReceiver(receiver);
        receiver = null;
        pool.shutdown();
    }
}

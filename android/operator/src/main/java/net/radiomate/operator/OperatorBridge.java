package net.radiomate.operator;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.system.Os;
import android.util.Base64;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** 앱 내부의 실행 엔진과 방송 데이터 사이를 연결한다. 웹 서버, 셸 명령, 공유 폴더 권한은 쓰지 않는다. */
public final class OperatorBridge {
    private OperatorBridge() {}
    private static final ExecutorService JOBS = Executors.newSingleThreadExecutor();
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final AtomicBoolean BUSY = new AtomicBoolean();
    private static volatile String details = "";
    private static volatile boolean active;
    private static File engine;

    // 자동 백업 및 기기 간 자동 복원에서 제외되는 전용 폴더에만 평문 설정을 보관한다.
    static File home(Context c) { return new File(c.getNoBackupFilesDir(), "radio"); }
    public static boolean hasData(Context c) {
        return new File(home(c),"device-state/settings.json").isFile()
            && new File(home(c),"device-state/data/studio.sqlite").isFile();
    }
    public static boolean running(Context c) { return active; }
    public static String status(Context c) {
        if (!details.isEmpty()) return details;
        return hasData(c) ? "시작할 준비가 됐어요" : "PC에서 이전 파일을 가져오세요";
    }

    public static void start(Context c) {
        if (!hasData(c) || active || !BUSY.compareAndSet(false, true)) return;
        active = true;
        details = "방송 연결 준비 중";
        try {
            c.startForegroundService(new Intent(c, BotService.class));
        } catch (RuntimeException error) {
            finished("앱을 화면에 열고 다시 시작하세요.");
        }
    }

    public static void stop(Context c) {
        if (!active) return;
        details = "연결 종료 중";
        c.stopService(new Intent(c, BotService.class));
    }

    static void report(String text) { details = text; }
    static void finished(String text) {
        details = text;
        active = false;
        BUSY.set(false);
    }

    private interface Task { void execute(Context context) throws Exception; }
    private static void submit(Context c, Task task, String failure, Consumer<String> result) {
        if (!BUSY.compareAndSet(false, true)) {
            MAIN.post(() -> result.accept("이미 작업 중입니다."));
            return;
        }
        Context app = c.getApplicationContext();
        JOBS.execute(() -> {
            boolean ok = false;
            try { task.execute(app); ok = true; }
            catch (Exception ignored) { /* 파서 오류, 개인 파일 경로, 키를 화면과 로그에 남기지 않는다. */ }
            finally { BUSY.set(false); }
            String message = ok ? null : failure;
            MAIN.post(() -> result.accept(message));
        });
    }

    public static void selfTest(Context c, Consumer<String> result) {
        submit(c, app -> {
            if (!"SELFTEST OK".equals(once(app, "selftest", ""))) throw new IOException();
        }, "기기 점검 실패. 기기 호환성과 여유 공간을 확인하세요.", result);
    }

    public static void load(Context c, Uri file, String code, Consumer<String> result) {
        submit(c, app -> {
            if (hasData(app)) throw new IOException();
            String input = code.replaceAll("[-\\s]", "");
            if (!input.matches("[a-fA-F0-9]{32}")) throw new IOException();
            File root = home(app);
            directory(root);
            // 이전 중 강제 종료되면 백업 복원물이 일부 남을 수 있다. 완료된 설정 파일은 삭제하지 않는다.
            File state = new File(root, "device-state");
            if (new File(state, "settings.json").exists()) throw new IOException();
            if (state.exists()) removeTree(state);
            File stage = new File(root, "incoming");
            if (stage.exists()) removeTree(stage);
            directory(stage);
            try {
                try (InputStream stream = app.getContentResolver().openInputStream(file)) {
                    if (stream == null) throw new IOException();
                    unpackPhone(stream, stage);
                }
                String answer = once(app, "import", input);
                if (!answer.matches("IMPORTED [1-9][0-9]*") || !hasData(app)) throw new IOException();
                details = "저장된 방송 " + answer.substring(9) + "개 · 시작 준비 완료";
            } finally {
                removeTree(stage);
            }
        }, "이전 파일과 코드가 일치하는지, 저장 공간이 충분한지 확인하세요.", result);
    }

    private static void directory(File dir) throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
    }

    // 앱이 만든 전용 임시 폴더에만 사용한다. 심볼릭 링크를 따라 기기 바깥 파일을 삭제하지 않는다.
    private static void removeTree(File item) throws IOException {
        if (java.nio.file.Files.isDirectory(item.toPath(), java.nio.file.LinkOption.NOFOLLOW_LINKS)) {
            File[] list = item.listFiles();
            if (list == null) throw new IOException();
            for (File child : list) removeTree(child);
        }
        java.nio.file.Files.deleteIfExists(item.toPath());
    }

    // 사용자 ZIP의 이름을 경로로 사용하지 않는다. 두 고정 항목만 허용하고 스트림 실제 크기도 제한한다.
    static void unpackPhone(InputStream input, File stage) throws IOException {
        Set<String> names = new HashSet<>();
        try (ZipInputStream archive = new ZipInputStream(new BufferedInputStream(input))) {
            ZipEntry part;
            while ((part = archive.getNextEntry()) != null) {
                String name = part.getName();
                if (!names.add(name) || part.getMethod() != ZipEntry.STORED) throw new IOException();
                int max;
                if (name.equals("settings.bin")) max = 64 * 1024;
                else if (name.equals("full.rmbak")) max = 514 * 1024 * 1024;
                else throw new IOException();
                if (part.getSize() < 29 || part.getSize() > max) throw new IOException();
                copy(archive, new File(stage, name), max);
            }
        }
        if (names.size() != 2) throw new IOException();
    }

    private static void copy(InputStream input, File output, int limit) throws IOException {
        if (!output.createNewFile()) throw new IOException();
        try (OutputStream dest = new BufferedOutputStream(new FileOutputStream(output))) {
            byte[] buffer = new byte[32768];
            int size;
            while ((size = input.read(buffer)) != -1) {
                limit -= size;
                if (limit < 0) throw new IOException();
                dest.write(buffer, 0, size);
            }
        }
    }

    // 서명된 APK에 포함된 모듈만 압축 해제한다. 사용자 이전 파일의 내용을 코드로 실행하지 않는다.
    private static synchronized File prepare(Context c) throws Exception {
        if (engine != null && new File(engine, "tools/android-runner.mjs").isFile()) return engine;
        File dir = new File(c.getCodeCacheDir(), "radio-engine");
        if (dir.exists()) removeTree(dir);
        directory(dir);
        try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(c.getAssets().open("engine.zip")))) {
            ZipEntry part;
            while ((part = zip.getNextEntry()) != null) {
                String name = part.getName();
                if (!name.matches("(?:(?:tools|public)/)?[a-zA-Z0-9_-]+\\.(?:mjs|json)")) throw new IOException();
                File output = new File(dir, name);
                directory(output.getParentFile());
                copy(zip, output, 16 * 1024 * 1024);
                if (!output.setReadOnly()) throw new IOException();
            }
        }
        // APK 설치 시 Android는 lib*.so 이름의 파일만 네이티브 경로에 배치한다.
        // 버전이 붙은 ELF 의존성 이름은 읽기 전용 원본을 가리키는 링크로 해결한다.
        File libs = new File(c.getApplicationInfo().nativeLibraryDir);
        for (String[] alias : new String[][] {
            {"libz.so.1","librm_z.so"}, {"libcrypto.so.4","librm_crypto.so"},
            {"libssl.so.4","librm_ssl.so"}, {"libicuuc.so.79","librm_icuuc.so"},
            {"libicudata.so.79","librm_icudata.so"}, {"libicui18n.so.79","librm_icui18n.so"}
        }) {
            File library = new File(libs, alias[1]);
            if (!library.isFile()) throw new IOException();
            Os.symlink(library.getAbsolutePath(), new File(dir, alias[0]).getAbsolutePath());
        }
        engine = dir;
        return dir;
    }

    // Node 빌드의 외부 앱 기본 경로에 의존하지 않도록 이 기기의 시스템 신뢰 루트를 사용한다.
    private static void trustRoots(File pem) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidCAStore");
        store.load(null);
        int count = 0;
        try (PrintWriter out = new PrintWriter(new OutputStreamWriter(
                new FileOutputStream(pem), StandardCharsets.US_ASCII))) {
            for (Enumeration<String> all=store.aliases(); all.hasMoreElements();) {
                String id = all.nextElement();
                if (!id.startsWith("system:")) continue;
                out.println("-----BEGIN CERTIFICATE-----");
                out.print(Base64.encodeToString(store.getCertificate(id).getEncoded(), Base64.DEFAULT));
                out.println("-----END CERTIFICATE-----");
                count++;
            }
            if (count == 0 || out.checkError()) throw new IOException();
        }
    }

    static Process launch(Context c, String action) throws Exception {
        return engineProcess(c, action).start();
    }

    // 계측 시험도 같은 런타임과 시스템 인증서 묶음으로 HTTPS를 확인할 수 있게 구성과 실행을 분리한다.
    static ProcessBuilder engineProcess(Context c, String action) throws Exception {
        File dir = prepare(c);
        File base = home(c);
        directory(base);
        String lib = c.getApplicationInfo().nativeLibraryDir;
        ProcessBuilder builder = new ProcessBuilder(lib + "/libnode_runner.so", "tools/android-runner.mjs", action);
        builder.directory(dir);
        Map<String,String> env = builder.environment();
        env.remove("NODE_OPTIONS");
        // 계측 시험에서만 테스트 APK의 가짜 SSE 응답을 불러온다. 배포 빌드는 이 분기를 제거한다.
        if (BuildConfig.DEBUG && BotService.simulateBroadcast && action.equals("run")) {
            if (!c.getPackageName().equals("net.radiomate.operator.testbuild")) throw new IOException();
            File mock = new File(dir, "offline.mjs");
            if (!mock.exists()) {
                try (InputStream in = c.getAssets().open("offline.mjs")) { copy(in, mock, 8192); }
            }
            env.put("NODE_OPTIONS", "--import=" + mock.toURI().toASCIIString());
        }
        env.put("RADIOMATE_HOME", base.getAbsolutePath());
        env.put("HOME", base.getAbsolutePath());
        env.put("TMPDIR", c.getCacheDir().getAbsolutePath());
        env.put("NODE_NO_WARNINGS", "1");
        env.put("LD_LIBRARY_PATH", dir.getAbsolutePath() + ":" + lib);
        env.put("OPENSSL_CONF", "/dev/null");
        if (action.equals("run")) {
            File roots = new File(dir, "system.pem");
            trustRoots(roots);
            env.put("SSL_CERT_FILE", roots.getAbsolutePath());
            env.put("NODE_EXTRA_CA_CERTS", roots.getAbsolutePath());
        }
        // 네이티브 오류는 사용자의 입력이나 원본 경로를 포함할 수 있으므로 수집하지 않는다.
        builder.redirectError(ProcessBuilder.Redirect.to(new File("/dev/null")));
        return builder;
    }

    private static String once(Context c, String action, String code) throws Exception {
        Process child = launch(c, action);
        try {
            // 인증 코드는 명령행·환경변수 대신 한 줄짜리 비공개 파이프로만 전달한다.
            try (OutputStream out = child.getOutputStream()) {
                if (!code.isEmpty()) out.write((code + "\n").getBytes(StandardCharsets.US_ASCII));
            }
            if (!child.waitFor(180, TimeUnit.SECONDS) || child.exitValue() != 0) throw new IOException();
            try (BufferedReader in = new BufferedReader(new InputStreamReader(child.getInputStream(), StandardCharsets.UTF_8))) {
                String response = in.readLine();
                if (response == null) throw new IOException();
                return response;
            }
        } finally {
            if (child.isAlive()) child.destroyForcibly();
        }
    }
}

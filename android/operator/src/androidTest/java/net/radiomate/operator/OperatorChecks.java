package net.radiomate.operator;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/** Android SDK만으로 설치된 시험 APK의 파일 가져오기와 실제 서비스 수명 주기를 점검한다. */
public final class OperatorChecks extends Instrumentation {
    private static final String TEST_PACKAGE = "net.radiomate.operator.testbuild";
    // tools/android-fixture.mjs가 만든 시험 파일 전용 코드. 운영 파일을 입력받지 않는다.
    private static final String CODE = "0123456789abcdef0123456789abcdef";
    private String phase = "debug-package";
    private int childExit = -1;
    private int serviceState;
    private Activity screen;
    private boolean simulated;
    private boolean checkHttps;

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        checkHttps = arguments != null && "yes".equals(arguments.getString("https"));
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        int outcome = Activity.RESULT_CANCELED;
        try {
            exercise();
            outcome = Activity.RESULT_OK;
            result.putString("stream", "\nOperatorChecks OK: cold start, offline selftest, wrong code, "
                    + "import, restart, duplicate refusal, 2 simulated broadcasts, service stop\n");
        } catch (Throwable failure) {
            // 예외 메시지·Uri·앱 데이터·인증값을 그대로 넘기지 않는다.
            StringBuilder trace = new StringBuilder("\nOperatorChecks FAILED: ").append(phase)
                    .append(" childExit=").append(childExit).append(" serviceState=").append(serviceState);
            for (int depth = 0; failure != null && depth < 4; depth++, failure = failure.getCause()) {
                trace.append("\n").append(failure.getClass().getSimpleName());
                int count = 0;
                for (StackTraceElement line : failure.getStackTrace()) {
                    if (!line.getClassName().startsWith("net.radiomate.operator.")) continue;
                    trace.append(" ").append(line.getMethodName()).append(":").append(line.getLineNumber());
                    if (++count == 4) break;
                }
            }
            result.putString("stream", trace.append("\n").toString());
            result.putString("failedStage", phase);
        } finally {
            finish(outcome, result);
        }
    }

    private void step(String name) {
        phase = name;
        childExit = -1;
        Bundle progress = new Bundle();
        progress.putString("stream", "\nOperatorChecks " + name + "\n");
        sendStatus(1, progress);
    }

    private static void require(boolean ok) {
        if (!ok) throw new AssertionError();
    }

    // 메인 스레드의 예외를 계측 스레드에 전달하고, 긴 파일 복원은 UI에서 기다리지 않는다.
    private void onUi(Runnable action) throws Exception {
        FutureTask<Void> task = new FutureTask<>(action, null);
        runOnMainSync(task);
        task.get();
    }

    private void openScreen(Context context) throws Exception {
        Intent intent = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        screen = startActivitySync(intent);
        waitForIdleSync();
        require(screen instanceof MainActivity);
        onUi(() -> require(!screen.isFinishing() && !screen.isDestroyed()));
    }

    private void closeScreen() throws Exception {
        if (screen == null) return;
        onUi(screen::finish);
        waitForIdleSync();
        screen = null;
    }

    private void callback(Consumer<Consumer<String>> task, boolean success) throws Exception {
        CompletableFuture<String> result = new CompletableFuture<>();
        task.accept(result::complete);
        // Bridge의 내부 제한(180초)보다 충분히 길게 두어 실제 실패와 대기 시간 초과를 구분한다.
        require((result.get(200, TimeUnit.SECONDS) == null) == success);
    }

    // 이미 실행한 프로세스가 가진 값이 아니라 새 Node가 내부 저장소에서 두 방송을 읽는지 확인한다.
    private void checkSaved(Context context) throws Exception {
        Process process = OperatorBridge.launch(context, "check");
        try {
            process.getOutputStream().close();
            require(process.waitFor(60, TimeUnit.SECONDS));
            childExit = process.exitValue();
            require(childExit == 0);
            try (BufferedReader lines = new BufferedReader(new InputStreamReader(
                    process.getInputStream(), StandardCharsets.UTF_8))) {
                require("CHECKED 2".equals(lines.readLine()));
                require(lines.readLine() == null);
            }
        } finally {
            if (process.isAlive()) process.destroyForcibly();
        }
    }

    private static void await(BooleanSupplier condition) {
        long deadline = SystemClock.elapsedRealtime() + 60_000;
        while (!condition.getAsBoolean()) {
            require(SystemClock.elapsedRealtime() < deadline);
            SystemClock.sleep(100);
        }
    }

    private void service(Context context) throws Exception {
        step("foreground-start");
        // 서비스가 시험용 APK에서만 허용하는 오프라인 엔진으로 시작한다.
        // 앱의 실행 파일을 바꾸거나 사용자 파일을 실행하지 않는다.
        require(BuildConfig.DEBUG);
        BotService.simulateBroadcast = true;
        simulated = true;
        onUi(() -> OperatorBridge.start(screen));
        await(() -> {
            // 시작 거절(1), 준비 중(2), 두 방송 연결(3)은 원문 오류 없이 구분한다.
            serviceState = !OperatorBridge.running(context) ? 1 :
                    OperatorBridge.status(context).contains("방송 연결 2개") ? 3 : 2;
            require(serviceState != 1);
            return serviceState == 3;
        });
        step("activity-closed");
        closeScreen();
        SystemClock.sleep(4000);
        require(OperatorBridge.running(context) && OperatorBridge.status(context).contains("방송 연결 2개"));
        openScreen(context);
        step("foreground-stop");
        onUi(() -> OperatorBridge.stop(screen));
        await(() -> !OperatorBridge.running(context));
        serviceState = 4;
        BotService.simulateBroadcast = false;
        simulated = false;
    }

    private void exercise() throws Exception {
        Context context = getTargetContext();
        require(TEST_PACKAGE.equals(context.getPackageName()));
        require((context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        step("empty-install");
        File home = OperatorBridge.home(context);
        File state = new File(home, "device-state");
        File incoming = new File(home, "incoming");
        // 완료되지 않은 가져오기나 기존 사용자 데이터가 있으면 삭제하지 않고 중단한다.
        require(!Files.exists(state.toPath(), LinkOption.NOFOLLOW_LINKS));
        require(!Files.exists(incoming.toPath(), LinkOption.NOFOLLOW_LINKS));
        require(!OperatorBridge.hasData(context) && !OperatorBridge.running(context));

        File sample = File.createTempFile("operator-check-", ".rmphone", context.getCacheDir());
        try {
            step("cold-launch");
            openScreen(context);
            require(!OperatorBridge.hasData(context) && !OperatorBridge.running(context));

            step("packaged-engine-selftest");
            try {
                callback(done -> OperatorBridge.selfTest(context, done), true);
            } catch (AssertionError failure) {
                // Bridge는 사용자 화면에 내부 오류를 노출하지 않는다. 실패 때만 오프라인
                // 자가 진단을 다시 실행해 네이티브 프로세스 종료 코드만 시험 결과에 남긴다.
                Process diagnostic = OperatorBridge.launch(context, "selftest");
                try {
                    diagnostic.getOutputStream().close();
                    childExit = diagnostic.waitFor(45, TimeUnit.SECONDS) ? diagnostic.exitValue() : -2;
                } finally {
                    if (diagnostic.isAlive()) diagnostic.destroyForcibly();
                }
                throw failure;
            }
            require(!state.exists() && !OperatorBridge.running(context));

            if (checkHttps) {
                step("anonymous-https");
                // 명시적으로 요청한 경우에만 공개 호스트에 인증 없이 HEAD 한 번을 보낸다.
                // 방송 API 호출, 리디렉션, 자격증명 또는 사용자 파일 읽기는 없다.
                ProcessBuilder tls = OperatorBridge.engineProcess(context, "run");
                String program = "fetch('https://kr-openapi.spooncast.net/', " +
                        "{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(15000)})" +
                        ".then(r=>process.exit(r.status>=100 ? 0:1)).catch(()=>process.exit(2))";
                Process probe = tls.command(tls.command().get(0), "-e", program).start();
                try {
                    probe.getOutputStream().close();
                    require(probe.waitFor(30, TimeUnit.SECONDS));
                    childExit = probe.exitValue();
                    require(childExit == 0);
                    step("https-ok");
                } finally {
                    if (probe.isAlive()) probe.destroyForcibly();
                }
            }
            step("copy-androidTest-asset");
            // 테스트 APK의 assets에서 읽어 이 시험이 만든 캐시 파일 하나로만 복사한다.
            try (InputStream in = getContext().getAssets().open("fake.rmphone");
                 FileOutputStream out = new FileOutputStream(sample)) {
                byte[] buffer = new byte[8192];
                int n;
                while ((n = in.read(buffer)) != -1) out.write(buffer, 0, n);
            }
            Uri uri = Uri.fromFile(sample);
            step("reject-wrong-code");
            callback(done -> OperatorBridge.load(context, uri, "f" + CODE.substring(1), done), false);
            require(!state.exists() && !incoming.exists() && !OperatorBridge.hasData(context));

            step("import-two");
            callback(done -> OperatorBridge.load(context, uri, CODE, done), true);
            require(OperatorBridge.hasData(context) && !incoming.exists());
            require(OperatorBridge.status(context).contains("저장된 방송 2개"));
            require(!OperatorBridge.running(context));

            step("reopen-activity-check-storage");
            closeScreen();
            openScreen(context);
            checkSaved(context);
            step("reject-existing-state");
            callback(done -> OperatorBridge.load(context, uri, CODE, done), false);
            require(!incoming.exists());
            checkSaved(context);
            service(context);
            step("reopen-after-service-stop");
            checkSaved(context);
            require(!new File(state, "data/server.lock").exists());
        } finally {
            // 기존 앱 데이터를 정리하지 않는다. 이 실행에서 만든 임시 파일과 모의 서비스만 정리한다.
            if (simulated) {
                OperatorBridge.stop(context);
                await(() -> !OperatorBridge.running(context));
                BotService.simulateBroadcast = false;
            }
            closeScreen();
            Files.deleteIfExists(sample.toPath());
        }
    }
}

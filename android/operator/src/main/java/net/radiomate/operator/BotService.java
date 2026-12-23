package net.radiomate.operator;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/** 사용자가 시작한 동안만 실시간 방송 스트림을 유지한다. 화면을 닫아도 알림에서 중지할 수 있다. */
public final class BotService extends Service {
    private static final String CHANNEL = "broadcasts";
    private static final String STOP = "net.radiomate.operator.STOP";
    private static final int ID = 41;
    static volatile boolean simulateBroadcast; // 디버그 계측 시험에서만 참조한다.
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean stopping;
    private volatile Process process;
    private Thread worker;
    private PowerManager.WakeLock cpu;
    private NotificationManager notifications;
    private String latest;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(new NotificationChannel(CHANNEL,
            "실시간 방송 연결", NotificationManager.IMPORTANCE_LOW));
    }

    private Notification notification(String text) {
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), flags);
        PendingIntent stop = PendingIntent.getService(this, 1,
            new Intent(this, BotService.class).setAction(STOP), flags);
        return new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_radio_status)
            .setContentTitle("라디오메이트 봇")
            .setContentText(text)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setContentIntent(open)
            .addAction(new Notification.Action.Builder(null, "봇 중지", stop).build())
            .build();
    }

    private final Runnable update = () -> {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        if (!stopping && latest != null) notifications.notify(ID, notification(latest));
    };

    // 전화 화면을 강제로 켜지 않는다. 실행 중에만 CPU를 사용하고 종료·예외 시 반납한다.
    private final Runnable refreshLock = new Runnable() {
        @Override public void run() {
            if (stopping) return;
            cpu.acquire(TimeUnit.MINUTES.toMillis(35));
            main.postDelayed(this, TimeUnit.MINUTES.toMillis(30));
        }
    };

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if (intent == null || STOP.equals(intent.getAction()) || !OperatorBridge.running(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (worker != null) return START_NOT_STICKY;
        try {
            Notification notice = notification("방송 연결 준비 중");
            if (Build.VERSION.SDK_INT >= 34)
                startForeground(ID, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(ID, notice);
            cpu = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,
                "RadioMate:LiveEvents");
            cpu.setReferenceCounted(false);
            refreshLock.run();
            worker = new Thread(this::runEngine, "radio-engine");
            worker.start();
        } catch (RuntimeException error) {
            OperatorBridge.finished("알림 및 백그라운드 실행 설정을 확인하세요.");
            stopSelf();
        }
        // 앱을 강제 종료했을 때 사용자의 뜻과 달리 재시작하지 않는다.
        return START_NOT_STICKY;
    }

    private void runEngine() {
        String finalState = "방송 연결이 끊겼어요. 기기 점검 후 다시 시작하세요.";
        try {
            process = OperatorBridge.launch(this, "run");
            if (stopping) requestExit(process);
            try (BufferedReader in = new BufferedReader(new InputStreamReader(
                    process.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = in.readLine()) != null) {
                    if (line.startsWith("STATUS ") && !stopping) {
                        String text = line.substring(7);
                        main.post(() -> {
                            if (stopping) return;
                            OperatorBridge.report(text);
                            latest = text;
                            main.removeCallbacks(update);
                            main.postDelayed(update, 300);
                        });
                    } else if (line.startsWith("ERROR ")) {
                        finalState = "방송 설정과 중복 실행 여부를 확인하세요.";
                    } else if (line.equals("STOPPED")) {
                        finalState = "봇을 중지했습니다.";
                    }
                }
            }
            process.waitFor();
        } catch (Exception error) {
            finalState = "실행할 수 없습니다. 기기 점검을 진행하세요.";
        } finally {
            Process child = process;
            if (child != null && child.isAlive()) child.destroy();
            String result = finalState;
            main.post(() -> {
                if (!stopping) stopSelf();
                OperatorBridge.finished(result);
            });
        }
    }

    // stop은 저장된 동의를 폐기하지 않는다. 갱신 중이던 토큰의 저장이 끝날 때까지 기다린다.
    private boolean exitRequested;
    private synchronized void requestExit(Process child) {
        if (exitRequested) return;
        exitRequested = true;
        new Thread(() -> {
            try {
                child.getOutputStream().write("stop\n".getBytes(StandardCharsets.US_ASCII));
                child.getOutputStream().close();
            } catch (IOException ignored) { child.destroy(); }
            try {
                if (!child.waitFor(40, TimeUnit.SECONDS)) child.destroyForcibly();
            } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
        }, "radio-stop").start();
    }

    @Override public void onDestroy() {
        stopping = true;
        main.removeCallbacks(refreshLock);
        main.removeCallbacks(update);
        if (cpu != null && cpu.isHeld()) cpu.release();
        Process child = process;
        if (child != null && child.isAlive()) requestExit(child);
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}

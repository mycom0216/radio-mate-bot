package net.radiomate.operator;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputFilter;
import android.text.InputType;
import android.text.method.PasswordTransformationMethod;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.Locale;

import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;
import static android.view.ViewGroup.LayoutParams.WRAP_CONTENT;

/** 방송 중인 기기 한 대에서만 쓰는 운영 화면. 계정, 파일 경로, 인증 정보는 표시하지 않는다. */
public final class MainActivity extends Activity {
    private static final int PICK_FILE = 71;
    private static final int NOTIFICATIONS = 72;
    private static final int PAPER = 0xFFFFFBF7, INK = 0xFF392632, SUB = 0xFF6C5358;
    private static final int ROSE = 0xFFBA304E, LINE = 0xFFEEDBD3, GREEN = 0xFF11674D;

    // 회전할 때만 작업 상태와 선택 중인 문서의 임시 읽기 권한을 메모리에서 이어받는다.
    // URI와 코드는 Bundle이나 디스크에 쓰지 않는다. 입력 중이던 코드는 항상 비운다.
    private static final class Progress {
        boolean busy, failed, asked;
        long transitionUntil;
        String message = "";
        Uri selected;

        void finish(String message, boolean failed) {
            this.message = message;
            this.failed = failed;
            busy = false;
        }
    }

    private Progress progress;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Button start, stop, load, check;
    private TextView headline, summary, notice, guidance;
    private LinearLayout importPanel;
    private AlertDialog prompt;

    // 서비스 알림에서 중지한 경우도 반영한다. 화면이 보이지 않으면 폴링을 멈춘다.
    private final Runnable poll = new Runnable() {
        @Override public void run() {
            refresh();
            main.postDelayed(this, 1000);
        }
    };

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        progress = (Progress) getLastNonConfigurationInstance();
        if (progress == null) progress = new Progress();

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(PAPER);
        scroll.setVerticalScrollBarEnabled(false);
        fitSystemBars(scroll);
        LinearLayout page = new LinearLayout(this) {
            @Override protected void onMeasure(int width, int height) {
                int cap = Math.min(MeasureSpec.getSize(width), dp(544));
                super.onMeasure(MeasureSpec.makeMeasureSpec(cap, MeasureSpec.EXACTLY), height);
            }
        };
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(18), dp(16), dp(18), dp(24));
        scroll.addView(page, new FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT,
                Gravity.TOP | Gravity.CENTER_HORIZONTAL));
        setContentView(scroll);

        LinearLayout header = row();
        TextView name = label("RadioMate", 23, INK, true);
        name.setCompoundDrawablesWithIntrinsicBounds(R.drawable.operator_mark, 0, 0, 0);
        name.setCompoundDrawablePadding(dp(9));
        header.addView(name, weighted());
        check = button("기기 점검", false, 14, v -> selfTest());
        header.addView(check, WRAP_CONTENT, WRAP_CONTENT);
        add(page, header, 0);

        LinearLayout hero = panel();
        GradientDrawable wash = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xFFFFEEE2, 0xFFFFE7EB});
        wash.setCornerRadius(dp(26));
        hero.setBackground(wash);
        hero.setGravity(Gravity.CENTER_HORIZONTAL);
        ImageView radio = new ImageView(this);
        radio.setImageResource(R.drawable.operator_radio);
        radio.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        hero.addView(radio, MATCH_PARENT, dp(114));
        headline = label("", 24, INK, true);
        headline.setGravity(Gravity.CENTER);
        add(hero, headline, 10);
        summary = label("", 14, SUB, false);
        summary.setGravity(Gravity.CENTER);
        add(hero, summary, 5);

        LinearLayout controls = row();
        start = button("봇 시작", true, 17, v -> startBot());
        stop = button("중지", false, 17, v -> stopBot());
        controls.addView(start, weighted());
        LinearLayout.LayoutParams gap = weighted();
        gap.leftMargin = dp(10);
        controls.addView(stop, gap);
        add(hero, controls, 19);
        add(page, hero, 18);

        notice = label("", 14, SUB, true);
        notice.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        notice.setGravity(Gravity.CENTER);
        add(page, notice, 14);

        importPanel = panel();
        importPanel.setBackground(round(Color.WHITE, 21, LINE));
        add(importPanel, label("기존 방송 가져오기", 18, INK, true), 0);
        add(importPanel, label("PC에서 만든 .rmphone 파일을 선택하고 이전 코드 32자리를 입력하세요.",
                15, SUB, false), 6);
        load = button("이전 파일 가져오기", true, 16, v -> chooseFile());
        add(importPanel, load, 16);
        add(page, importPanel, 16);

        guidance = label("", 14, SUB, false);
        guidance.setPadding(dp(6), 0, dp(6), 0);
        add(page, guidance, 16);
        refresh();
    }

    @Override public Object onRetainNonConfigurationInstance() { return progress; }

    @Override protected void onStart() {
        super.onStart();
        main.post(poll);
        if (prompt == null && progress.selected != null) askCode(progress.selected);
    }

    @Override protected void onStop() {
        main.removeCallbacks(poll);
        if (!isChangingConfigurations()) progress.selected = null;
        if (prompt != null) prompt.dismiss();
        super.onStop();
    }

    private boolean occupied() {
        return progress.busy || SystemClock.elapsedRealtime() < progress.transitionUntil;
    }

    private void refresh() {
        boolean active = OperatorBridge.running(this);
        boolean ready = OperatorBridge.hasData(this);
        boolean available = !occupied();
        start.setEnabled(available && ready && !active);
        stop.setEnabled(available && active);
        check.setEnabled(available && !active);
        load.setEnabled(available && !active && !ready);
        importPanel.setVisibility(ready || active ? View.GONE : View.VISIBLE);

        headline.setTextColor(active ? GREEN : INK);
        update(headline, active ? "봇 실행 중" : ready ? "봇 대기 중" : "봇 설정하기");
        // running은 프로세스 상태다. 실제 방송 연결이나 동의 유효 여부는 요약에만 표시한다.
        update(summary, OperatorBridge.status(this));
        update(guidance, active ? "방송에 응답하려면 이 휴대폰이 인터넷에 연결돼 있어야 해요."
                : ready ? "기존 PC의 봇을 종료한 뒤 시작하세요. 같은 방송에 두 기기가 연결되면 응답이 끊길 수 있어요."
                : "이전 파일과 코드는 본인 기기에서만 사용하세요. 다른 사람에게 공유하면 안 돼요.");
        notice.setVisibility(progress.message.isEmpty() ? View.GONE : View.VISIBLE);
        notice.setTextColor(progress.failed ? ROSE : progress.busy ? SUB : GREEN);
        update(notice, progress.message);
    }

    private static void update(TextView view, String text) {
        if (!view.getText().equals(text)) view.setText(text);
    }

    private void startBot() {
        if (occupied() || OperatorBridge.running(this) || !OperatorBridge.hasData(this)) return;
        transition();
        try {
            // 서비스 시작은 화면에서 직접 누른 시점에 처리한다. 알림 수락 여부로 시작을 막지 않는다.
            OperatorBridge.start(this);
        } catch (RuntimeException ignored) {
            problem("봇을 시작하지 못했어요. 기기 점검 후 다시 시도하세요.");
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && !progress.asked &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            progress.asked = true;
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATIONS);
        }
    }

    private void stopBot() {
        if (occupied() || !OperatorBridge.running(this)) return;
        transition();
        try { OperatorBridge.stop(this); }
        catch (RuntimeException ignored) { problem("중지하지 못했어요. 잠시 후 다시 시도하세요."); }
    }

    private void transition() {
        progress.message = "";
        progress.transitionUntil = SystemClock.elapsedRealtime() + 1000;
        refresh();
    }

    private void selfTest() {
        if (occupied() || OperatorBridge.running(this)) return;
        Progress job = begin("이 기기의 실행 환경을 점검하고 있어요.");
        try {
            // Bridge는 메인 스레드에 고정 메시지만 보낸다. 이전 Activity가 회전 후에도
            // 점검이 끝날 때까지 남지 않도록 진행 상태 객체만 콜백에 전달한다.
            OperatorBridge.selfTest(getApplicationContext(), error ->
                    job.finish(error == null ? "기기 점검 완료. 실제 방송 연결은 시작 후 확인하세요."
                            : error, error != null));
        } catch (RuntimeException ignored) { problem("기기 점검을 실행하지 못했어요."); }
    }

    private Progress begin(String message) {
        progress.message = message;
        progress.failed = false;
        progress.busy = true;
        refresh();
        return progress;
    }

    private void problem(String message) {
        progress.finish(message, true);
        refresh();
    }

    private void chooseFile() {
        if (occupied() || OperatorBridge.running(this) || OperatorBridge.hasData(this)) return;
        // 일부 문서 공급자는 .rmphone의 MIME을 인식하지 못한다. 내용 검증은 가져오기에서 수행한다.
        // 선택한 파일 하나만 일시적으로 읽고 저장소 전체 권한이나 영구 URI 권한을 요청하지 않는다.
        Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*").putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try { startActivityForResult(open, PICK_FILE); }
        catch (ActivityNotFoundException ignored) { problem("기기에 파일 선택 앱이 필요해요."); }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILE || result != RESULT_OK || occupied() ||
                OperatorBridge.running(this) || OperatorBridge.hasData(this)) return;
        Uri uri = data == null ? null : data.getData();
        if (uri == null || !"content".equals(uri.getScheme())) {
            problem("이 휴대폰에 저장된 이전 파일 하나를 선택하세요.");
            return;
        }
        askCode(uri);
    }

    private void askCode(Uri uri) {
        if (occupied() || OperatorBridge.running(this) || OperatorBridge.hasData(this)) {
            progress.selected = null;
            return;
        }
        progress.selected = uri;
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setHint("32자리 이전 코드");
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD |
                InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        // Android의 마지막 입력 문자 잠깐 보이기까지 끈다. 화면 회전·자동완성·키보드 학습도 제외한다.
        input.setTransformationMethod(new PasswordTransformationMethod() {
            @Override public void onTextChanged(CharSequence text, int start, int before, int count) {}
        });
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(96)});
        input.setSaveEnabled(false);
        input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        if (Build.VERSION.SDK_INT >= 30) input.setImportantForContentCapture(View.IMPORTANT_FOR_CONTENT_CAPTURE_NO);
        input.setImeOptions(EditorInfo.IME_ACTION_DONE | EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING |
                EditorInfo.IME_FLAG_NO_EXTRACT_UI);

        FrameLayout box = new FrameLayout(this);
        box.setPadding(dp(20), dp(8), dp(20), 0);
        box.addView(input, MATCH_PARENT, WRAP_CONTENT);
        AlertDialog dialog = new AlertDialog.Builder(this, android.R.style.Theme_Material_Light_Dialog_Alert)
                .setTitle("이전 코드 입력")
                .setMessage("PC에서 받은 코드를 입력하세요. 공백과 하이픈은 생략해도 돼요.")
                .setView(box)
                .setNegativeButton("취소", (d, button) -> progress.selected = null)
                .setPositiveButton("가져오기", null)
                .create();
        prompt = dialog;
        dialog.setOnCancelListener(d -> progress.selected = null);
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        dialog.setOnDismissListener(d -> {
            input.getText().clear();
            if (prompt == dialog) prompt = null;
        });
        dialog.show();
        input.requestFocus();
        Button confirm = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        confirm.setTextColor(ROSE);
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setTextColor(SUB);
        confirm.setOnClickListener(v -> {
            String code = input.getText().toString().replaceAll("[\\s-]", "").toLowerCase(Locale.ROOT);
            if (!code.matches("[0-9a-f]{32}")) {
                input.setError("숫자와 영문 A~F로 된 32자리를 확인하세요.");
                return;
            }
            input.getText().clear();
            progress.selected = null;
            dialog.dismiss();
            if (occupied() || OperatorBridge.running(this) || OperatorBridge.hasData(this)) return;
            Progress job = begin("이전 파일을 확인하고 있어요.");
            try {
                // 성공 시 Bridge.status가 저장된 방송 수를 보여 주므로 같은 안내를 중복하지 않는다.
                OperatorBridge.load(getApplicationContext(), uri, code, error ->
                        job.finish(error == null ? "" : error, error != null));
            } catch (RuntimeException ignored) { problem("파일을 열지 못했어요. 다시 선택하세요."); }
        });
        input.setOnEditorActionListener((field, action, event) ->
                action == EditorInfo.IME_ACTION_DONE && confirm.performClick());
    }

    // Android 15 이상에서는 상태 표시줄과 내비게이션 영역 아래로 콘텐츠가 확장된다.
    // 가로 모드의 카메라 영역까지 제외하고, 작은 기기와 큰 글씨에서는 페이지 전체를 스크롤한다.
    @SuppressWarnings("deprecation")
    private void fitSystemBars(View root) {
        Window window = getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN |
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE |
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
    }

    private int dp(int size) { return Math.round(getResources().getDisplayMetrics().density * size); }

    private LinearLayout row() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.HORIZONTAL);
        layout.setGravity(Gravity.CENTER_VERTICAL);
        return layout;
    }

    private LinearLayout panel() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(dp(19), dp(20), dp(19), dp(20));
        return layout;
    }

    private void add(LinearLayout parent, View child, int top) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT);
        params.topMargin = dp(top);
        parent.addView(child, params);
    }

    private LinearLayout.LayoutParams weighted() {
        return new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1);
    }

    private TextView label(String text, int size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setTypeface(Typeface.DEFAULT, bold ? Typeface.BOLD : Typeface.NORMAL);
        view.setLineSpacing(dp(2), 1);
        return view;
    }

    private GradientDrawable round(int fill, int radius, int stroke) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(fill);
        bg.setCornerRadius(dp(radius));
        if (stroke != Color.TRANSPARENT) bg.setStroke(dp(1), stroke);
        return bg;
    }

    private Button button(String text, boolean primary, int size, View.OnClickListener click) {
        Button view = new Button(this);
        view.setText(text);
        view.setTextSize(size);
        view.setAllCaps(false);
        view.setTypeface(Typeface.DEFAULT_BOLD);
        view.setStateListAnimator(null);
        view.setMinWidth(0);
        view.setMinHeight(dp(size < 16 ? 48 : 54));
        view.setPadding(dp(13), dp(10), dp(13), dp(10));
        int[] disabled = {-android.R.attr.state_enabled};
        int[] normal = {};
        StateListDrawable bg = new StateListDrawable();
        bg.addState(disabled, round(0xFFECDDD9, 16, Color.TRANSPARENT));
        bg.addState(normal, round(primary ? ROSE : Color.WHITE, 16, primary ? Color.TRANSPARENT : LINE));
        view.setBackground(new RippleDrawable(ColorStateList.valueOf(0x26000000), bg, null));
        view.setTextColor(new ColorStateList(new int[][]{disabled, normal},
                new int[]{0xFF775E60, primary ? Color.WHITE : ROSE}));
        view.setOnClickListener(click);
        return view;
    }
}

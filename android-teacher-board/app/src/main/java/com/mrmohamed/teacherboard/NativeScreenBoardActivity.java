package com.mrmohamed.teacherboard;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.PointF;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.github.barteksc.pdfviewer.PDFView;
import com.github.barteksc.pdfviewer.util.FitPolicy;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.HashSet;
import java.util.TimeZone;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class NativeScreenBoardActivity extends Activity {
  private static final String ARREARS_MESSAGE = "النقاط الموجبة متوقفة حتى تسوية المتأخرات";
  private static final int OPEN_PDF = 6201;
  private static final long POINT_SELECTION_MS = 5_000;
  private static final String[] REASON_KEYS = {
    "participation", "oral_recitation", "written_recitation", "homework",
    "activity", "quiz", "exam", "behavior"
  };
  private static final String[] REASON_LABELS = {
    "المشاركة", "التسميع الشفوي", "التسميع التحريري", "الواجب",
    "النشاط", "الاختبار", "الامتحان", "السلوك"
  };

  private final ExecutorService io = Executors.newSingleThreadExecutor();
  private final Handler main = new Handler(Looper.getMainLooper());
  private final List<SupabaseApi.Group> groups = new ArrayList<>();
  private final List<SupabaseApi.Student> students = new ArrayList<>();
  private final Map<String, TextView> countViews = new HashMap<>();
  private final List<PointEvent> pointEvents = new ArrayList<>();

  private SupabaseApi api;
  private SharedPreferences prefs;
  private FrameLayout root;
  private LinearLayout boardScreen;
  private FrameLayout touchOverlay;
  private String selectedStudentId;
  private long pointSelectionExpires;
  private View selectedStudentName;
  private Button selectedStudentAdd;
  private Button selectedStudentRemove;
  private final Runnable expirePointSelection = this::clearPointSelection;
  private LinearLayout boardLayout;
  private LinearLayout leftStudents;
  private LinearLayout rightStudents;
  private PDFView pdfView;
  private FrameLayout pdfStage;
  private DrawingView drawingView;
  private FrontBufferInkView frontInk;
  private TextView status;
  private TextView groupLabel;
  private Button reasonButton;
  private View toolbarView;
  private Button floatingPageButton;
  private Button floatingGroupButton;
  private EditText pageInput;
  private SupabaseApi.Group currentGroup;
  private String selectedReason = "participation";
  private Uri pendingPdfUri;
  private String loadedPdfGroupId = "";
  private int pdfLoadGeneration;
  private TextView bookMessage;
  private int pageCount;
  private boolean studentsVisible = true;
  private ToneGenerator tone;
  private long nextCelebrationAt;
  private boolean pointSyncRunning;
  private boolean pointSyncRequested;
  private boolean destroyed;
  private SupabaseApi.Group arrearsRefreshGroup;
  private final Runnable arrearsRefresh = new Runnable() {
    @Override public void run() {
      refreshStudentArrears();
      main.postDelayed(this, 8_000);
    }
  };
  private int selectedInkColor = Color.RED;
  private int colorIndex;
  private final int[] inkColors = {
    Color.RED, Color.rgb(35, 110, 210), Color.rgb(30, 145, 80), Color.BLACK
  };

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    hideSystemBars();
    api = new SupabaseApi(this);
    prefs = getSharedPreferences("native_screen_board", MODE_PRIVATE);
    selectedReason = prefs.getString("reason", "participation");
    readEvents();
    showStartingScreen();
    if (api.hasSavedSession()) restoreSession(); else showLogin();
  }

  private void showStartingScreen() {
    root = new FrameLayout(this);
    root.setBackgroundColor(Color.rgb(34, 57, 54));
    TextView loading = new TextView(this);
    loading.setText("جارٍ فتح حساب الشاشة…");
    loading.setTextColor(Color.WHITE);
    loading.setTextSize(24);
    loading.setGravity(Gravity.CENTER);
    root.addView(loading, new FrameLayout.LayoutParams(-1, -1));
    setContentView(root);
  }

  private void showLogin() {
    main.post(() -> {
      LinearLayout panel = new LinearLayout(this);
      panel.setOrientation(LinearLayout.VERTICAL);
      panel.setGravity(Gravity.CENTER);
      panel.setPadding(dp(70), dp(35), dp(70), dp(35));
      panel.setBackgroundColor(Color.WHITE);

      TextView title = text("حساب الشاشة", 30, Color.rgb(20, 69, 57));
      title.setGravity(Gravity.CENTER);
      EditText phone = input("رقم تليفون حساب الشاشة");
      phone.setInputType(android.text.InputType.TYPE_CLASS_PHONE);
      phone.setText("01113565398");
      EditText password = input("كلمة المرور");
      password.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
      Button login = largeButton("تسجيل الدخول");
      TextView message = text("سجّل الدخول مرة واحدة فقط؛ سيحتفظ التطبيق بالجلسة.", 17, Color.DKGRAY);
      message.setGravity(Gravity.CENTER);

      panel.addView(title, matchWrap(0, dp(16)));
      panel.addView(phone, matchHeight(dp(64), dp(8)));
      panel.addView(password, matchHeight(dp(64), dp(8)));
      panel.addView(login, matchHeight(dp(62), dp(10)));
      panel.addView(message, matchWrap(dp(10), 0));

      root.removeAllViews();
      FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(dp(820), -2, Gravity.CENTER);
      root.addView(panel, p);
      login.setOnClickListener(v -> {
        login.setEnabled(false);
        message.setText("جارٍ تسجيل الدخول…");
        io.execute(() -> {
          try {
            api.login(phone.getText().toString(), password.getText().toString());
            main.post(this::loadBoardData);
          } catch (Exception error) {
            main.post(() -> {
              login.setEnabled(true);
              message.setText(error.getMessage() == null ? "تعذر تسجيل الدخول" : error.getMessage());
            });
          }
        });
      });
    });
  }

  private void restoreSession() {
    io.execute(() -> {
      try {
        api.restoreSession();
        main.post(this::loadBoardData);
      } catch (Exception error) {
        api.clearSession();
        main.post(this::showLogin);
      }
    });
  }

  private void loadBoardData() {
    showBoard();
    status.setText("جارٍ تحميل المجموعات…");
    io.execute(() -> {
      try {
        List<SupabaseApi.Group> loaded = api.groups(today());
        main.post(() -> {
          groups.clear();
          groups.addAll(loaded);
          status.setText(groups.isEmpty() ? "لا توجد مجموعات نشطة" : "اختر المجموعة");
          String saved = prefs.getString("last_group", "");
          SupabaseApi.Group match = null;
          for (SupabaseApi.Group group : groups) if (group.id.equals(saved)) match = group;
          if (match != null) selectGroup(match); else if (!isTouchLocked()) chooseGroup();
        });
      } catch (Exception error) {
        main.post(() -> status.setText("تعذر تحميل المجموعات: " + friendly(error)));
      }
    });
  }

  private void showBoard() {
    root.removeAllViews();
    LinearLayout screen = new LinearLayout(this);
    boardScreen = screen;
    screen.setOrientation(LinearLayout.VERTICAL);
    screen.setBackgroundColor(Color.rgb(34, 57, 54));
    LinearLayout navigation = new LinearLayout(this);
    navigation.setOrientation(LinearLayout.HORIZONTAL);
    navigation.setGravity(Gravity.CENTER_VERTICAL);
    navigation.setBackgroundColor(Color.rgb(13, 59, 46));
    floatingPageButton = toolbarButton("⌗ صفحة");
    floatingPageButton.setOnClickListener(v -> showGoToPageDialog());
    floatingGroupButton = toolbarButton("المجموعة: اختر المجموعة");
    floatingGroupButton.setSingleLine(true);
    floatingGroupButton.setEllipsize(android.text.TextUtils.TruncateAt.END);
    floatingGroupButton.setOnClickListener(v -> chooseGroup());
    Button tools = toolbarButton("☰ الأدوات");
    tools.setOnClickListener(v -> toolbarView.setVisibility(
      toolbarView.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE));
    navigation.addView(floatingPageButton, new LinearLayout.LayoutParams(dp(112), -1));
    navigation.addView(floatingGroupButton, new LinearLayout.LayoutParams(0, -1, 1f));
    navigation.addView(tools, new LinearLayout.LayoutParams(dp(120), -1));
    Button freeze = toolbarButton("تثبيت السبورة");
    freeze.setOnClickListener(v -> {
      if (prefs.getString("touch_pin", "").isEmpty()) {
        showTouchPinDialog(false);
      } else {
        new AlertDialog.Builder(this).setTitle("تثبيت السبورة")
            .setMessage("يتوقف لمس الكتاب والأدوات لحد ما تدخل رقم القفل.")
            .setNegativeButton("إلغاء", null)
            .setPositiveButton("تثبيت", (dialog, which) -> changeTouchLock(true, prefs.getString("touch_pin", "")))
            .show();
      }
    });
    navigation.addView(freeze, new LinearLayout.LayoutParams(dp(142), -1));
    screen.addView(navigation, new LinearLayout.LayoutParams(-1, dp(48)));
    toolbarView = createToolbar();
    screen.addView(toolbarView, new LinearLayout.LayoutParams(-1, dp(52)));

    boardLayout = new LinearLayout(this);
    boardLayout.setOrientation(LinearLayout.HORIZONTAL);
    boardLayout.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);

    leftStudents = new LinearLayout(this);
    leftStudents.setOrientation(LinearLayout.VERTICAL);
    rightStudents = new LinearLayout(this);
    rightStudents.setOrientation(LinearLayout.VERTICAL);
    ScrollView leftScroll = studentScroll(leftStudents);
    ScrollView rightScroll = studentScroll(rightStudents);

    pdfStage = new FrameLayout(this);
    pdfView = new PDFView(this, null);
    pdfView.setBackgroundColor(Color.rgb(44, 70, 66));
    pdfView.setMinZoom(.6f);
    pdfView.setMidZoom(2f);
    pdfView.setMaxZoom(5f);
    pdfView.enableRenderDuringScale(true);
    pdfStage.addView(pdfView, new FrameLayout.LayoutParams(-1, -1));

    drawingView = new DrawingView(this);
    drawingView.setInputEnabled(false);
    drawingView.setPenColor(selectedInkColor);
    drawingView.setPenWidth(5f);
    drawingView.setEraserWidth(42f);
    pdfStage.addView(drawingView, new FrameLayout.LayoutParams(-1, -1));
    bookMessage = text("اختر المجموعة لفتح كتابها", 24, Color.WHITE);
    bookMessage.setGravity(Gravity.CENTER);
    bookMessage.setPadding(dp(24), dp(24), dp(24), dp(24));
    bookMessage.setBackgroundColor(Color.rgb(44, 70, 66));
    bookMessage.setOnClickListener(v -> pickPdf());
    pdfStage.addView(bookMessage, new FrameLayout.LayoutParams(-1, -1));
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      frontInk = new FrontBufferInkView(this);
      frontInk.setInputEnabled(false);
      frontInk.setInkColor(selectedInkColor);
      frontInk.setInkWidth(5f);
      frontInk.setStrokeListener((points, color, width) ->
        drawingView.commitScreenStroke(points, color, width));
      pdfStage.addView(frontInk, new FrameLayout.LayoutParams(-1, -1));
    }

    boardLayout.addView(leftScroll, new LinearLayout.LayoutParams(dp(250), -1));
    boardLayout.addView(pdfStage, new LinearLayout.LayoutParams(0, -1, 1f));
    boardLayout.addView(rightScroll, new LinearLayout.LayoutParams(dp(250), -1));
    screen.addView(boardLayout, new LinearLayout.LayoutParams(-1, 0, 1f));
    root.addView(screen, new FrameLayout.LayoutParams(-1, -1));

    touchOverlay = new FrameLayout(this);
    touchOverlay.setClickable(true);
    touchOverlay.setOnGenericMotionListener((view, event) -> true);
    Button unlock = toolbarButton("فك تثبيت السبورة");
    unlock.setBackgroundColor(Color.rgb(13, 59, 46));
    unlock.setTextColor(Color.WHITE);
    unlock.setOnClickListener(v -> showTouchPinDialog(true));
    FrameLayout.LayoutParams unlockLayout = new FrameLayout.LayoutParams(dp(185), dp(48), Gravity.TOP | Gravity.RIGHT);
    unlockLayout.setMargins(dp(8), dp(8), dp(8), 0);
    touchOverlay.addView(unlock, unlockLayout);
    root.addView(touchOverlay, new FrameLayout.LayoutParams(-1, -1));
    renderTouchLock();
  }

  private boolean isTouchLocked() {
    return touchOverlay != null && touchOverlay.getVisibility() == View.VISIBLE;
  }

  private void renderTouchLock() {
    boolean locked = prefs.getBoolean("touch_locked", false) && !prefs.getString("touch_pin", "").isEmpty();
    touchOverlay.setVisibility(locked ? View.VISIBLE : View.GONE);
    boardScreen.setImportantForAccessibility(locked
        ? View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS : View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
    boardScreen.setDescendantFocusability(locked
        ? android.view.ViewGroup.FOCUS_BLOCK_DESCENDANTS : android.view.ViewGroup.FOCUS_BEFORE_DESCENDANTS);
    if (locked && getCurrentFocus() != null) getCurrentFocus().clearFocus();
  }

  private boolean changeTouchLock(boolean locked, String pin) {
    if (!prefs.edit().putBoolean("touch_locked", locked).putString("touch_pin", pin).commit()) {
      toast("تعذر حفظ إعداد قفل اللمس على الجهاز");
      return false;
    }
    clearPointSelection();
    renderTouchLock();
    return true;
  }

  private EditText touchPinInput(String hint) {
    EditText pin = input(hint);
    pin.setInputType(android.text.InputType.TYPE_CLASS_NUMBER | android.text.InputType.TYPE_NUMBER_VARIATION_PASSWORD);
    pin.setFilters(new android.text.InputFilter[] { new android.text.InputFilter.LengthFilter(4) });
    return pin;
  }

  private void showTouchPinDialog(boolean unlock) {
    LinearLayout fields = new LinearLayout(this);
    fields.setOrientation(LinearLayout.VERTICAL);
    fields.setPadding(dp(20), dp(8), dp(20), 0);
    EditText pin = touchPinInput("رقم القفل");
    fields.addView(pin);
    EditText repeat = touchPinInput("تأكيد الرقم");
    if (!unlock) fields.addView(repeat);
    AlertDialog dialog = new AlertDialog.Builder(this)
        .setTitle(unlock ? "فك تثبيت السبورة" : "اختر رقمًا من ٤ خانات")
        .setView(fields)
        .setNegativeButton("إلغاء", null)
        .setPositiveButton("تأكيد", null)
        .create();
    dialog.show();
    dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
      String value = pin.getText().toString();
      if (!value.matches("[0-9]{4}")) {
        pin.setError("اكتب ٤ أرقام");
        return;
      }
      if (unlock ? !value.equals(prefs.getString("touch_pin", "")) : !value.contentEquals(repeat.getText())) {
        (unlock ? pin : repeat).setError(unlock ? "الرقم غير صحيح" : "الرقمان مختلفان");
        return;
      }
      if (changeTouchLock(!unlock, value)) dialog.dismiss();
    });
    pin.requestFocus();
    dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
  }

  private View createToolbar() {
    LinearLayout bar = new LinearLayout(this);
    bar.setOrientation(LinearLayout.HORIZONTAL);
    bar.setGravity(Gravity.CENTER_VERTICAL);
    bar.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
    bar.setPadding(dp(6), dp(4), dp(6), dp(4));
    bar.setBackgroundColor(Color.rgb(13, 59, 46));

    Button group = toolbarButton("المجموعة");
    groupLabel = text("لم تُحدد", 14, Color.WHITE);
    groupLabel.setGravity(Gravity.CENTER);
    reasonButton = toolbarButton("السبب: " + reasonLabel(selectedReason));
    Button undo = toolbarButton("↶ تراجع للطالب");
    Button hide = toolbarButton("إخفاء الأسماء");
    Button hideToolbar = toolbarButton("⇧ إخفاء الشريط");
    Button addPdf = toolbarButton("إضافة PDF");
    Button fit = toolbarButton("ملاءمة");
    Button hand = toolbarButton("✋ تحريك");
    Button pen = toolbarButton("✎ قلم");
    Button eraser = toolbarButton("⌫ ممحاة");
    Button inkColor = toolbarButton("● أحمر");
    Button inkUndo = toolbarButton("↶ رسم");
    Button inkClear = toolbarButton("مسح الرسم");
    Button minus = toolbarButton("−");
    Button plus = toolbarButton("+");
    pageInput = new EditText(this);
    pageInput.setText("1");
    pageInput.setTextSize(16);
    pageInput.setGravity(Gravity.CENTER);
    pageInput.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
    pageInput.setBackgroundColor(Color.WHITE);
    Button go = toolbarButton("اذهب");
    status = text("Native PDFium", 13, Color.WHITE);
    status.setGravity(Gravity.CENTER);

    bar.addView(group);
    bar.addView(groupLabel, new LinearLayout.LayoutParams(dp(160), dp(46)));
    bar.addView(reasonButton);
    bar.addView(undo);
    bar.addView(hide);
    bar.addView(hideToolbar);
    bar.addView(addPdf);
    bar.addView(fit);
    bar.addView(hand);
    bar.addView(pen);
    bar.addView(eraser);
    bar.addView(inkColor);
    bar.addView(inkUndo);
    bar.addView(inkClear);
    bar.addView(minus);
    bar.addView(plus);
    bar.addView(pageInput, new LinearLayout.LayoutParams(dp(76), dp(44)));
    bar.addView(go);
    bar.addView(status, new LinearLayout.LayoutParams(0, dp(46), 1f));

    group.setOnClickListener(v -> chooseGroup());
    reasonButton.setOnClickListener(v -> chooseReason());
    undo.setOnClickListener(v -> undoPoint());
    hide.setOnClickListener(v -> {
      studentsVisible = !studentsVisible;
      int visibility = studentsVisible ? View.VISIBLE : View.GONE;
      boardLayout.getChildAt(0).setVisibility(visibility);
      boardLayout.getChildAt(2).setVisibility(visibility);
      hide.setText(studentsVisible ? "إخفاء الأسماء" : "إظهار الأسماء");
    });
    hideToolbar.setOnClickListener(v -> {
      bar.setVisibility(View.GONE);
    });
    addPdf.setOnClickListener(v -> pickPdf());
    fit.setOnClickListener(v -> fitPdf());
    hand.setOnClickListener(v -> activateHand());
    pen.setOnClickListener(v -> activatePen());
    eraser.setOnClickListener(v -> activateEraser());
    inkColor.setOnClickListener(v -> {
      colorIndex = (colorIndex + 1) % inkColors.length;
      selectedInkColor = inkColors[colorIndex];
      String[] labels = {"● أحمر", "● أزرق", "● أخضر", "● أسود"};
      inkColor.setText(labels[colorIndex]);
      drawingView.setPenColor(selectedInkColor);
      if (frontInk != null) frontInk.setInkColor(selectedInkColor);
      activatePen();
    });
    inkUndo.setOnClickListener(v -> {
      clearFastInk();
      drawingView.undo();
    });
    inkClear.setOnClickListener(v -> {
      clearFastInk();
      drawingView.clearPage();
    });
    minus.setOnClickListener(v -> changeZoom(.75f));
    plus.setOnClickListener(v -> changeZoom(1.35f));
    go.setOnClickListener(v -> goToPage());
    activateHand();
    return bar;
  }

  private void activateHand() {
    clearFastInk();
    if (drawingView == null) return;
    drawingView.setInputEnabled(false);
    drawingView.setClickable(false);
    pdfView.bringToFront();
    drawingView.bringToFront();
  }

  private void activatePen() {
    if (drawingView == null) return;
    syncInkTransform();
    drawingView.setTool(DrawingView.Tool.PEN);
    drawingView.setPenColor(selectedInkColor);
    drawingView.setInputEnabled(frontInk == null);
    drawingView.bringToFront();
    if (frontInk != null) {
      frontInk.setInkColor(selectedInkColor);
      frontInk.setInputEnabled(true);
      frontInk.bringToFront();
    }
  }

  private void activateEraser() {
    clearFastInk();
    if (drawingView == null) return;
    syncInkTransform();
    drawingView.setTool(DrawingView.Tool.ERASER);
    drawingView.setInputEnabled(true);
    drawingView.bringToFront();
  }

  private void clearFastInk() {
    if (frontInk != null) {
      frontInk.setInputEnabled(false);
      frontInk.clearInk();
    }
  }

  private void syncInkTransform() {
    if (pdfView == null || pdfView.isRecycled() || drawingView == null) return;
    drawingView.setPdfTransform(pdfView.getZoom(), pdfView.getCurrentXOffset(), pdfView.getCurrentYOffset());
  }

  private void chooseGroup() {
    if (groups.isEmpty()) { toast("المجموعات غير متاحة بعد؛ تحقق من الاتصال وأعد فتح التطبيق"); return; }
    String[] labels = new String[groups.size()];
    for (int i = 0; i < groups.size(); i++) labels[i] = groups.get(i).name;
    new AlertDialog.Builder(this)
      .setTitle("اختر المجموعة")
      .setItems(labels, (dialog, which) -> selectGroup(groups.get(which)))
      .setNegativeButton("إلغاء", null)
      .show();
  }

  private void selectGroup(SupabaseApi.Group group) {
    if (currentGroup != null && currentGroup.id.equals(group.id) && pageCount > 0 &&
        pendingPdfUri != null && !pdfView.isRecycled()) {
      loadGroupStudents(group);
      return;
    }
    if (!loadedPdfGroupId.isEmpty() && pageCount > 0 && pdfView != null && !pdfView.isRecycled()) {
      prefs.edit().putInt("pdf_page_" + loadedPdfGroupId, pdfView.getCurrentPage()).apply();
    }
    currentGroup = group;
    prefs.edit().putString("last_group", group.id).apply();
    groupLabel.setText(group.name);
    floatingGroupButton.setText("المجموعة: " + group.name);
    status.setText("جارٍ تحميل الطلاب…");
    students.clear();
    renderStudents();
    openGroupPdf();
    loadGroupStudents(group);
  }

  private void loadGroupStudents(SupabaseApi.Group group) {
    io.execute(() -> {
      try {
        List<SupabaseApi.Student> loaded = api.students(group.id, today());
        main.post(() -> {
          if (destroyed || currentGroup != group) return;
          students.clear();
          students.addAll(loaded);
          renderStudents();
          if (pageCount > 0) status.setText(loaded.size() + " طالبًا");
          syncPending();
        });
      } catch (Exception error) {
        main.post(() -> {
          if (!destroyed && currentGroup == group) status.setText("تعذر تحميل الطلاب: " + friendly(error));
        });
      }
    });
  }

  private void refreshStudentArrears() {
    SupabaseApi.Group group = currentGroup;
    if (destroyed || group == null || arrearsRefreshGroup == group) return;
    arrearsRefreshGroup = group;
    io.execute(() -> {
      try {
        List<SupabaseApi.Student> refreshed = api.students(group.id, today());
        main.post(() -> {
          if (destroyed || currentGroup != group) return;
          boolean changed = refreshed.size() != students.size();
          if (!changed) {
            for (int index = 0; index < students.size(); index++) {
              SupabaseApi.Student before = students.get(index);
              SupabaseApi.Student after = refreshed.get(index);
              if (!before.id.equals(after.id) || before.awardsBlocked() != after.awardsBlocked()) {
                changed = true;
                break;
              }
            }
          }
          if (changed) {
            students.clear();
            students.addAll(refreshed);
            renderStudents();
          }
        });
      } catch (Exception ignored) {
        // Keep the last known status during a disconnect.
      } finally {
        main.post(() -> { if (arrearsRefreshGroup == group) arrearsRefreshGroup = null; });
      }
    });
  }

  private void chooseReason() {
    int selected = 0;
    for (int i = 0; i < REASON_KEYS.length; i++) if (REASON_KEYS[i].equals(selectedReason)) selected = i;
    new AlertDialog.Builder(this)
      .setTitle("سبب النقاط")
      .setSingleChoiceItems(REASON_LABELS, selected, (dialog, which) -> {
        selectedReason = REASON_KEYS[which];
        prefs.edit().putString("reason", selectedReason).apply();
        reasonButton.setText("السبب: " + REASON_LABELS[which]);
        renderStudents();
        dialog.dismiss();
      }).show();
  }

  private void renderStudents() {
    if (leftStudents == null || rightStudents == null) return;
    clearPointSelection();
    leftStudents.removeAllViews();
    rightStudents.removeAllViews();
    countViews.clear();
    int split = (students.size() + 1) / 2;
    for (int i = 0; i < students.size(); i++) {
      LinearLayout target = i < split ? leftStudents : rightStudents;
      target.addView(studentButton(students.get(i)), new LinearLayout.LayoutParams(-1, dp(62)));
    }
  }

  private View studentButton(SupabaseApi.Student student) {
    LinearLayout row = new LinearLayout(this);
    row.setOrientation(LinearLayout.HORIZONTAL);
    row.setGravity(Gravity.CENTER_VERTICAL);
    row.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
    row.setPadding(dp(7), dp(4), dp(7), dp(4));
    row.setBackgroundColor(Color.WHITE);
    LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(-1, dp(60));
    rowParams.setMargins(dp(5), dp(3), dp(5), dp(3));
    row.setLayoutParams(rowParams);

    TextView count = text(String.valueOf(pointCount(student.id)), 17, Color.WHITE);
    count.setGravity(Gravity.CENTER);
    count.setBackgroundColor(Color.rgb(22, 91, 72));
    boolean blocked = student.awardsBlocked();
    TextView name = text(blocked ? student.name + "\nمتأخرات" : student.name,
        blocked ? 14 : 17, Color.rgb(27, 43, 41));
    name.setGravity(Gravity.CENTER);
    Button add = new Button(this);
    add.setText("＋");
    add.setTextSize(22);
    add.setTextColor(Color.WHITE);
    add.setBackgroundColor(blocked ? Color.rgb(96, 108, 112) : Color.rgb(30, 128, 100));
    add.setEnabled(false);
    add.setAlpha(.45f);
    add.setContentDescription(blocked ? ARREARS_MESSAGE : "إضافة نقطة للطالب " + student.name);
    add.setPadding(0, 0, 0, 0);
    Button remove = new Button(this);
    remove.setText("−");
    remove.setContentDescription("خصم نقطة مستقل للطالب " + student.name);
    remove.setTextSize(22);
    remove.setTextColor(Color.WHITE);
    remove.setBackgroundColor(Color.rgb(174, 52, 48));
    remove.setPadding(0, 0, 0, 0);
    remove.setEnabled(false);
    remove.setAlpha(.45f);

    row.addView(count, new LinearLayout.LayoutParams(dp(42), dp(42)));
    row.addView(name, new LinearLayout.LayoutParams(0, dp(52), 1f));
    row.addView(remove, new LinearLayout.LayoutParams(dp(48), dp(52)));
    row.addView(add, new LinearLayout.LayoutParams(dp(52), dp(52)));
    countViews.put(student.id, count);
    name.setOnClickListener(v -> selectPointStudent(student, name, add, remove));
    add.setOnClickListener(v -> {
      if (consumePointSelection(student.id)) addPoint(student);
    });
    remove.setOnClickListener(v -> {
      if (consumePointSelection(student.id)) removePoint(student);
    });
    return row;
  }

  private void selectPointStudent(SupabaseApi.Student student, View name, Button add, Button remove) {
    if (isTouchLocked() || currentGroup == null) return;
    clearPointSelection();
    selectedStudentId = student.id;
    selectedStudentName = name;
    selectedStudentAdd = add;
    selectedStudentRemove = remove;
    pointSelectionExpires = android.os.SystemClock.elapsedRealtime() + POINT_SELECTION_MS;
    name.setSelected(true);
    name.setBackgroundColor(Color.rgb(217, 244, 232));
    add.setEnabled(!student.awardsBlocked());
    if (add.isEnabled()) add.setAlpha(1f);
    remove.setEnabled(true);
    remove.setAlpha(1f);
    main.postDelayed(expirePointSelection, POINT_SELECTION_MS);
  }

  private void clearPointSelection() {
    main.removeCallbacks(expirePointSelection);
    if (selectedStudentName != null) {
      selectedStudentName.setSelected(false);
      selectedStudentName.setBackgroundColor(Color.TRANSPARENT);
      selectedStudentAdd.setEnabled(false);
      selectedStudentAdd.setAlpha(.45f);
      selectedStudentRemove.setEnabled(false);
      selectedStudentRemove.setAlpha(.45f);
    }
    selectedStudentId = null;
    selectedStudentName = null;
    selectedStudentAdd = null;
    selectedStudentRemove = null;
  }

  private boolean consumePointSelection(String studentId) {
    if (isTouchLocked() || studentId == null || !studentId.equals(selectedStudentId)) return false;
    boolean fresh = android.os.SystemClock.elapsedRealtime() < pointSelectionExpires;
    clearPointSelection();
    return fresh;
  }

  private ScrollView studentScroll(LinearLayout content) {
    ScrollView scroll = new ScrollView(this);
    scroll.setFillViewport(false);
    scroll.setBackgroundColor(Color.rgb(29, 55, 52));
    scroll.addView(content, new ScrollView.LayoutParams(-1, -2));
    return scroll;
  }

  private void addPoint(SupabaseApi.Student student) {
    if (currentGroup == null) return;
    if (student.awardsBlocked()) {
      toast(ARREARS_MESSAGE);
      return;
    }
    PointEvent event = new PointEvent();
    event.id = UUID.randomUUID().toString().replace("-", "");
    event.studentId = student.id;
    event.studentName = student.name;
    event.groupId = currentGroup.id;
    event.date = today();
    event.reason = selectedReason;
    event.points = 1;
    pointEvents.add(event);
    saveEvents();
    updateStudentCount(student.id);
    syncPending();
  }

  private void removePoint(SupabaseApi.Student student) {
    if (currentGroup == null) return;
    if (pointCount(student.id) - queuedDeductions(student.id) <= 0) {
      confirmIndependentDeduction(student);
      return;
    }
    queueDeduction(student);
  }

  private void confirmIndependentDeduction(SupabaseApi.Student student) {
    String groupId = currentGroup.id;
    String reason = selectedReason;
    String date = today();
    new AlertDialog.Builder(this)
        .setTitle("تأكيد خصم مستقل")
        .setMessage(student.name + ": لا توجد نقاط مؤكدة تكفي للخصم لهذا السبب. "
            + "لإلغاء إضافة سابقة استخدم زر التراجع.")
        .setNegativeButton("إلغاء", null)
        .setPositiveButton("خصم نقطة", (dialog, which) -> {
          if (!destroyed && currentGroup != null && groupId.equals(currentGroup.id)
              && reason.equals(selectedReason) && date.equals(today())) queueDeduction(student);
        })
        .show();
  }

  private void queueDeduction(SupabaseApi.Student student) {
    PointEvent deduction = new PointEvent();
    deduction.id = UUID.randomUUID().toString().replace("-", "");
    deduction.studentId = student.id;
    deduction.studentName = student.name;
    deduction.groupId = currentGroup.id;
    deduction.date = today();
    deduction.reason = selectedReason;
    deduction.points = -1;
    pointEvents.add(deduction);
    saveEvents();
    updateStudentCount(student.id);
    syncPending();
  }

  private void undoPoint() {
    String studentId = selectedStudentId;
    if (currentGroup == null || !consumePointSelection(studentId)) {
      toast("اختر اسم الطالب قبل التراجع");
      return;
    }
    PointEvent original = null;
    for (int i = pointEvents.size() - 1; i >= 0; i--) {
      PointEvent item = pointEvents.get(i);
      if (!item.rejected && item.points > 0 && item.studentId.equals(studentId) && matchesPointView(item, studentId) && !item.undone) {
        original = item;
        break;
      }
    }
    if (original == null) {
      toast("لا توجد إضافة لهذا الطالب والسبب للتراجع عنها");
      return;
    }
    original.undone = true;
    PointEvent undo = new PointEvent();
    undo.id = UUID.randomUUID().toString().replace("-", "");
    undo.undoOf = original.id;
    undo.studentId = original.studentId;
    undo.studentName = original.studentName;
    undo.groupId = original.groupId;
    undo.date = original.date;
    undo.reason = original.reason;
    undo.points = -1;
    pointEvents.add(undo);
    saveEvents();
    updateStudentCount(original.studentId);
    syncPending();
  }

  private int pointCount(String studentId) {
    if (currentGroup == null) return 0;
    int total = 0;
    for (PointEvent item : pointEvents) {
      if (item.synced && matchesPointView(item, studentId)) total += item.points;
    }
    return total;
  }

  private int queuedDeductions(String studentId) {
    int pending = 0;
    for (PointEvent item : pointEvents) {
      if (!item.synced && !item.rejected && item.points < 0 && matchesPointView(item, studentId)) pending -= item.points;
    }
    return pending;
  }

  private boolean matchesPointView(PointEvent item, String studentId) {
    return currentGroup != null && item.studentId.equals(studentId) && item.groupId.equals(currentGroup.id)
        && item.date.equals(today()) && item.reason.equals(selectedReason);
  }

  private void updateStudentCount(String studentId) {
    TextView view = countViews.get(studentId);
    if (view != null) view.setText(String.valueOf(pointCount(studentId)));
  }

  // The UI thread owns the ledger. The worker only sends a snapshot.
  private void syncPending() {
    if (destroyed) return;
    if (pointSyncRunning) {
      pointSyncRequested = true;
      return;
    }
    List<PointEvent> batch = new ArrayList<>();
    Map<String, PointSyncResult> knownResults = new HashMap<>();
    for (PointEvent event : pointEvents) {
      if (event.synced || event.rejected) {
        knownResults.put(event.id, new PointSyncResult(event, event.synced, event.rejected, event.error));
      } else {
        batch.add(event);
      }
    }
    if (batch.isEmpty()) return;

    pointSyncRunning = true;
    io.execute(() -> {
      List<PointSyncResult> results = new ArrayList<>();
      for (PointEvent event : batch) {
        PointSyncResult original = knownResults.get(event.undoOf);
        if (!event.undoOf.isEmpty() && (original == null || !original.accepted)) {
          if (original == null || original.rejected) {
            results.add(new PointSyncResult(event, false, true, "الإضافة الأصلية غير مؤكدة"));
          }
          continue;
        }
        try {
          JSONObject result = api.queuePoint(event.studentId, event.points,
              "teacher_board_" + event.id, event.date, event.reason, event.groupId);
          boolean accepted = result.optBoolean("success", false)
              && !result.optBoolean("blocked", false) && !result.optBoolean("closed", false);
          String error = accepted ? "" : result.optString("message", "تعذر تسجيل النقطة");
          boolean rejected = event.points > 0 && result.optBoolean("blocked", false) && ARREARS_MESSAGE.equals(error);
          PointSyncResult outcome = new PointSyncResult(event, accepted, rejected, error);
          outcome.celebrate = accepted && event.points > 0 && !result.optBoolean("already_applied", false);
          knownResults.put(event.id, outcome);
          results.add(outcome);
        } catch (Exception error) {
          String message = friendly(error);
          if ("STUDENT_NOT_REQUIRED_FOR_SESSION".equals(message)) {
            PointSyncResult excluded = new PointSyncResult(event, false, true, "الطالب غير مطلوب حضوره");
            knownResults.put(event.id, excluded);
            results.add(excluded);
            continue;
          }
          results.add(new PointSyncResult(event, false, false, message));
          break;
        }
      }
      main.post(() -> finishPointSync(results));
    });
  }

  private void finishPointSync(List<PointSyncResult> results) {
    if (destroyed) return;
    pointSyncRunning = false;
    String rejection = "";
    for (PointSyncResult result : results) {
      result.event.synced = result.accepted;
      result.event.rejected = result.rejected;
      result.event.error = result.error;
      if (result.accepted) updateStudentCount(result.event.studentId);
      if (result.celebrate) playCelebration();
      if (result.rejected) {
        rejection = result.error;
        applyArrearsRefusal(result.event);
      }
    }
    saveEvents();

    int pending = 0;
    String lastError = "";
    for (PointEvent event : pointEvents) {
      if (!event.synced && !event.rejected) {
        pending++;
        if (!event.error.isEmpty()) lastError = event.error;
      }
    }
    if (!lastError.isEmpty()) status.setText("معلّق " + pending + " — " + lastError);
    else if (pending > 0) status.setText("جارٍ إرسال " + pending + " نقطة…");
    else if (!rejection.isEmpty()) status.setText(rejection);
    else status.setText("تم إرسال النقاط");

    // A tap while the worker is busy requests one follow-up batch.
    boolean runAgain = pointSyncRequested;
    pointSyncRequested = false;
    if (runAgain) syncPending();
  }

  private void applyArrearsRefusal(PointEvent event) {
    if (event.points > 0) {
      for (SupabaseApi.Student student : students) {
        if (!student.id.equals(event.studentId) || student.awardsBlocked()) continue;
        student.dueSessions = 3;
        renderStudents();
        toast(ARREARS_MESSAGE);
        break;
      }
    }
    updateStudentCount(event.studentId);
  }

  private static final class PointSyncResult {
    final PointEvent event;
    final boolean accepted;
    final boolean rejected;
    final String error;
    boolean celebrate;

    PointSyncResult(PointEvent event, boolean accepted, boolean rejected, String error) {
      this.event = event;
      this.accepted = accepted;
      this.rejected = rejected;
      this.error = error;
    }
  }

  private void readEvents() {
    pointEvents.clear();
    try {
      JSONArray rows = new JSONArray(prefs.getString("point_events", "[]"));
      for (int i = 0; i < rows.length(); i++) pointEvents.add(PointEvent.fromJson(rows.getJSONObject(i)));
    } catch (Exception ignored) {}
  }

  private void saveEvents() {
    JSONArray rows = new JSONArray();
    int start = Math.max(0, pointEvents.size() - 1500);
    Set<String> undoOrigins = new HashSet<>();
    for (PointEvent event : pointEvents) {
      if (!event.synced && !event.rejected && !event.undoOf.isEmpty()) undoOrigins.add(event.undoOf);
    }
    for (int i = 0; i < pointEvents.size(); i++) {
      PointEvent event = pointEvents.get(i);
      if (i >= start || (!event.synced && !event.rejected) || undoOrigins.contains(event.id)) rows.put(event.toJson());
    }
    prefs.edit().putString("point_events", rows.toString()).apply();
  }

  private void pickPdf() {
    if (currentGroup == null) { toast("اختر المجموعة أولًا"); return; }
    prefs.edit().putString("pdf_picker_group", currentGroup.id).apply();
    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
    intent.addCategory(Intent.CATEGORY_OPENABLE);
    intent.setType("application/pdf");
    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
    startActivityForResult(intent, OPEN_PDF);
  }

  @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    if (requestCode != OPEN_PDF) return;
    String targetGroupId = prefs.getString("pdf_picker_group", "");
    prefs.edit().remove("pdf_picker_group").apply();
    if (resultCode != RESULT_OK || data == null || data.getData() == null || targetGroupId.isEmpty()) return;
    Uri uri = data.getData();
    try { getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); }
    catch (SecurityException ignored) {}
    prefs.edit()
      .putString("pdf_uri_" + targetGroupId, uri.toString())
      .putInt("pdf_page_" + targetGroupId, 0)
      .apply();
    if (currentGroup != null && targetGroupId.equals(currentGroup.id)) loadPdf(uri, 0);
  }

  private void clearBookView(String message) {
    ++pdfLoadGeneration;
    pageCount = 0;
    pendingPdfUri = null;
    loadedPdfGroupId = "";
    clearFastInk();
    if (drawingView != null) drawingView.clearDocument();
    PDFView previous = pdfView;
    if (previous != null) {
      previous.recycle();
      pdfStage.removeView(previous);
    }
    // A fresh viewer isolates PDFium's asynchronous decode callbacks for each book.
    pdfView = new PDFView(this, null);
    pdfView.setBackgroundColor(Color.rgb(44, 70, 66));
    pdfView.setMinZoom(.6f);
    pdfView.setMidZoom(2f);
    pdfView.setMaxZoom(5f);
    pdfView.enableRenderDuringScale(true);
    pdfStage.addView(pdfView, 0, new FrameLayout.LayoutParams(-1, -1));
    pageInput.setText("1");
    bookMessage.setText(message);
    bookMessage.setVisibility(View.VISIBLE);
    bookMessage.bringToFront();
    status.setText(message);
  }

  private void openGroupPdf() {
    if (currentGroup == null || pdfView == null) return;
    String saved = prefs.getString("pdf_uri_" + currentGroup.id, "");
    if (saved.isEmpty()) {
      clearBookView("لا يوجد كتاب محفوظ لمجموعة " + currentGroup.name + "\nاضغط هنا لاختيار كتابها مرة واحدة");
      return;
    }
    int savedPage = Math.max(0, prefs.getInt("pdf_page_" + currentGroup.id, 0));
    try { loadPdf(Uri.parse(saved), savedPage); }
    catch (Exception error) { clearBookView("تعذر فتح كتاب المجموعة — اضغط هنا لاختياره مرة أخرى"); }
  }

  private boolean isCurrentPdfLoad(int generation, String groupId, PDFView viewer) {
    return generation == pdfLoadGeneration && pdfView == viewer &&
      currentGroup != null && groupId.equals(currentGroup.id);
  }

  private void loadPdf(Uri uri, int page) {
    if (currentGroup == null) return;
    final String groupId = currentGroup.id;
    clearBookView("جارٍ فتح كتاب " + currentGroup.name + "…");
    final int generation = pdfLoadGeneration;
    final PDFView viewer = pdfView;
    loadedPdfGroupId = groupId;
    pendingPdfUri = uri;
    viewer.fromUri(uri)
      .enableSwipe(true)
      .swipeHorizontal(false)
      .enableDoubletap(true)
      .defaultPage(Math.max(0, page))
      .onLoad(count -> {
        if (!isCurrentPdfLoad(generation, groupId, viewer)) return;
        pageCount = count;
        int actualPage = viewer.getCurrentPage();
        drawingView.setPage(actualPage);
        viewer.post(this::syncInkTransform);
        pageInput.setText(String.valueOf(actualPage + 1));
        bookMessage.setVisibility(View.GONE);
        updatePageStatus(actualPage);
      })
      .onPageScroll((current, offset) -> {
        if (isCurrentPdfLoad(generation, groupId, viewer)) syncInkTransform();
      })
      .onPageChange((current, count) -> {
        if (!isCurrentPdfLoad(generation, groupId, viewer)) return;
        clearFastInk();
        pageCount = count;
        drawingView.setPage(current);
        viewer.post(this::syncInkTransform);
        pageInput.setText(String.valueOf(current + 1));
        prefs.edit().putInt("pdf_page_" + groupId, current).apply();
        updatePageStatus(current);
      })
      .onError(error -> {
        if (!isCurrentPdfLoad(generation, groupId, viewer)) return;
        pageCount = 0;
        bookMessage.setText("تعذر فتح كتاب المجموعة — اضغط هنا لاختياره مرة أخرى");
        bookMessage.setVisibility(View.VISIBLE);
        bookMessage.bringToFront();
        status.setText("تعذر فتح كتاب المجموعة");
      })
      .onPageError((number, error) -> {
        if (isCurrentPdfLoad(generation, groupId, viewer)) status.setText("تعذر تجهيز صفحة " + (number + 1));
      })
      .enableAnnotationRendering(true)
      .enableAntialiasing(true)
      .spacing(dp(10))
      .autoSpacing(false)
      .pageFitPolicy(FitPolicy.WIDTH)
      .fitEachPage(true)
      .pageSnap(false)
      .pageFling(false)
      .nightMode(false)
      .load();
  }

  private void updatePageStatus(int page) {
    status.setText("صفحة " + (page + 1) + " / " + pageCount + " • PDFium");
  }

  private void goToPage() {
    if (pageCount <= 0 || pdfView == null || pdfView.isRecycled()) return;
    int page;
    try { page = Integer.parseInt(pageInput.getText().toString().trim()); }
    catch (Exception error) { toast("اكتب رقم صفحة صحيح"); return; }
    if (page < 1 || page > pageCount) { toast("رقم الصفحة من 1 إلى " + pageCount); return; }
    pdfView.jumpTo(page - 1, true);
    pdfView.post(this::syncInkTransform);
  }

  private void showGoToPageDialog() {
    if (pageCount <= 0 || pdfView == null || pdfView.isRecycled()) {
      toast("افتح كتاب PDF أولًا");
      return;
    }
    EditText input = new EditText(this);
    input.setText(String.valueOf(pdfView.getCurrentPage() + 1));
    input.setSelectAllOnFocus(true);
    input.setTextSize(22);
    input.setGravity(Gravity.CENTER);
    input.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
    input.setHint("من 1 إلى " + pageCount);
    int horizontalPadding = dp(28);
    FrameLayout container = new FrameLayout(this);
    container.setPadding(horizontalPadding, dp(8), horizontalPadding, 0);
    container.addView(input, new FrameLayout.LayoutParams(-1, dp(58)));

    AlertDialog dialog = new AlertDialog.Builder(this)
      .setTitle("الانتقال إلى صفحة")
      .setMessage("اكتب رقم الصفحة المطلوبة من 1 إلى " + pageCount)
      .setView(container)
      .setPositiveButton("فتح", null)
      .setNegativeButton("إلغاء", null)
      .create();
    dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
      int requested;
      try { requested = Integer.parseInt(input.getText().toString().trim()); }
      catch (Exception error) {
        input.setError("اكتب رقم صفحة صحيح");
        return;
      }
      if (requested < 1 || requested > pageCount) {
        input.setError("رقم الصفحة من 1 إلى " + pageCount);
        return;
      }
      pageInput.setText(String.valueOf(requested));
      pdfView.jumpTo(requested - 1, true);
      pdfView.post(this::syncInkTransform);
      dialog.dismiss();
    }));
    dialog.show();
    input.requestFocus();
    dialog.getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
  }

  private void fitPdf() {
    if (!canZoom()) return;
    pdfView.zoomCenteredTo(pdfView.getMinZoom(), new PointF(pdfView.getWidth() / 2f, pdfView.getHeight() / 2f));
    pdfView.loadPages();
    pdfView.post(this::syncInkTransform);
  }

  private void changeZoom(float factor) {
    if (!canZoom()) return;
    float target = Math.max(pdfView.getMinZoom(), Math.min(pdfView.getMaxZoom(), pdfView.getZoom() * factor));
    pdfView.zoomCenteredTo(target, new PointF(pdfView.getWidth() / 2f, pdfView.getHeight() / 2f));
    pdfView.loadPages();
    pdfView.post(this::syncInkTransform);
  }

  private boolean canZoom() { return pdfView != null && !pdfView.isRecycled() && pdfView.getWidth() > 0; }

  private void playCelebration() {
    long now = android.os.SystemClock.uptimeMillis();
    if (now < nextCelebrationAt) return;
    nextCelebrationAt = now + 250;
    playPointTone(ToneGenerator.TONE_PROP_BEEP, 90);
    main.postDelayed(() -> playPointTone(ToneGenerator.TONE_PROP_ACK, 140), 100);
  }

  private void playPointTone(int type, int duration) {
    if (destroyed) return;
    try {
      if (tone == null) tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 85);
      tone.startTone(type, duration);
    } catch (RuntimeException ignored) {
      // Audio is optional and must never interrupt point recording.
    }
  }

  private String today() {
    SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
    format.setTimeZone(TimeZone.getTimeZone("Africa/Cairo"));
    return format.format(new Date());
  }

  private String reasonLabel(String key) {
    for (int i = 0; i < REASON_KEYS.length; i++) if (REASON_KEYS[i].equals(key)) return REASON_LABELS[i];
    return "المشاركة";
  }

  private Button toolbarButton(String label) {
    Button button = new Button(this);
    button.setText(label);
    button.setAllCaps(false);
    button.setTextSize(13);
    button.setMinHeight(0);
    button.setMinimumHeight(0);
    button.setPadding(dp(9), 0, dp(9), 0);
    return button;
  }

  private Button largeButton(String label) {
    Button button = new Button(this);
    button.setText(label);
    button.setAllCaps(false);
    button.setTextSize(20);
    return button;
  }

  private EditText input(String hint) {
    EditText edit = new EditText(this);
    edit.setHint(hint);
    edit.setTextSize(20);
    edit.setGravity(Gravity.CENTER_VERTICAL | Gravity.RIGHT);
    edit.setPadding(dp(18), 0, dp(18), 0);
    return edit;
  }

  private TextView text(String value, float size, int color) {
    TextView view = new TextView(this);
    view.setText(value);
    view.setTextSize(size);
    view.setTextColor(color);
    return view;
  }

  private LinearLayout.LayoutParams matchHeight(int height, int top) {
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, height);
    p.topMargin = top;
    return p;
  }

  private LinearLayout.LayoutParams matchWrap(int top, int bottom) {
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
    p.topMargin = top;
    p.bottomMargin = bottom;
    return p;
  }

  private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
  private void toast(String message) { Toast.makeText(this, message, Toast.LENGTH_SHORT).show(); }
  private String friendly(Exception error) { return error.getMessage() == null ? "تعذر الاتصال" : error.getMessage(); }

  private void hideSystemBars() {
    getWindow().getDecorView().setSystemUiVisibility(
      View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN |
      View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN |
      View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
    );
  }

  @Override protected void onResume() {
    super.onResume();
    main.post(arrearsRefresh);
  }

  @Override protected void onPause() {
    main.removeCallbacks(arrearsRefresh);
    clearPointSelection();
    super.onPause();
  }

  @Override protected void onDestroy() {
    destroyed = true;
    if (pdfView != null && !pdfView.isRecycled()) pdfView.recycle();
    if (tone != null) tone.release();
    io.shutdownNow();
    super.onDestroy();
  }

  private static final class PointEvent {
    String id = "";
    String studentId = "";
    String studentName = "";
    String groupId = "";
    String date = "";
    String reason = "participation";
    String error = "";
    String undoOf = "";
    int points;
    boolean synced;
    boolean rejected;
    boolean undone;

    JSONObject toJson() {
      try {
        return new JSONObject().put("id", id).put("studentId", studentId).put("studentName", studentName)
          .put("groupId", groupId).put("date", date).put("reason", reason).put("points", points)
          .put("synced", synced).put("rejected", rejected).put("undone", undone)
          .put("undoOf", undoOf).put("error", error);
      } catch (Exception ignored) { return new JSONObject(); }
    }

    static PointEvent fromJson(JSONObject row) {
      PointEvent event = new PointEvent();
      event.id = row.optString("id", "");
      event.studentId = row.optString("studentId", "");
      event.studentName = row.optString("studentName", "طالب");
      event.groupId = row.optString("groupId", "");
      event.date = row.optString("date", "");
      event.reason = row.optString("reason", "participation");
      event.points = row.optInt("points", 0);
      event.synced = row.optBoolean("synced", false);
      event.undone = row.optBoolean("undone", false);
      event.error = row.optString("error", "");
      event.undoOf = row.optString("undoOf", "");
      event.rejected = row.optBoolean("rejected", !event.synced && event.points > 0 && ARREARS_MESSAGE.equals(event.error));
      return event;
    }
  }
}

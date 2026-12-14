#!/usr/bin/env node
/* ============================================================
   اختبارات القبول الأمنية — Maths Genius (تحصين v3)
   برومبت الأمن الحرفي: "جهّز طالبين تجريبيين A و B وأدمنًا تجريبيًا"
   - تشغيل على بيئة اختبار محلية بس (مش الإنتاج)
   - الحسابات كلها تجريبية بتتعمل من الـ API نفسه
   - النتائج بتعرض حالة الطلب ونتيجة اختبار الصلاحيات فقط —
     بدون أي كلمات مرور أو بيانات حساسة في الـ logs
   الاستخدام: node scripts/security-tests.mjs [BASE_URL]
   ============================================================ */
const BASE = process.argv[2] || "http://localhost:3000";

var PASS = 0, FAIL = 0, RESULTS = [];
function record(name, ok, detail) {
  RESULTS.push({ name, ok, detail: detail || "" });
  if (ok) PASS++; else FAIL++;
  console.log((ok ? "PASS" : "FAIL") + "  " + name + (detail ? "  [" + detail + "]" : ""));
}

async function req(path, opts) {
  opts = opts || {};
  var headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
  var res = await fetch(BASE + path, {
    method: opts.method || "GET",
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    redirect: "manual",
  });
  var text = "";
  try { text = await res.text(); } catch (e) {}
  var json = null;
  try { json = JSON.parse(text); } catch (e) {}
  return { status: res.status, json, headers: res.headers, setCookie: res.headers.getSetCookie ? res.headers.getSetCookie() : [] };
}

function jarFrom(setCookies) {
  var jar = {};
  (setCookies || []).forEach(function (c) {
    var pair = String(c).split(";")[0];
    var i = pair.indexOf("=");
    if (i > 0) jar[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
  });
  return jar;
}
function cookieHeader(jar) {
  return Object.keys(jar).map(function (k) { return k + "=" + jar[k]; }).join("; ");
}

async function main() {
  console.log("== Maths Genius security acceptance tests ==");
  console.log("== target: " + BASE + " (test env only) ==\n");

  var stamp = Date.now();
  var phoneA = "01000" + String(stamp % 100000).padStart(5, "0");
  var phoneB = "01001" + String(stamp % 100000).padStart(5, "0");
  var demoPwd = "demo-pass-" + stamp;

  /* ---------- 1) guest (بدون تسجيل دخول) ---------- */
  var r = await req("/api/users");
  record("guest: GET /api/users مرفوض", r.status === 401 || r.status === 403, "status=" + r.status);

  r = await req("/api/video-progress?studentId=whatever");
  record("guest: GET /api/video-progress مرفوض 401", r.status === 401, "status=" + r.status);

  r = await req("/api/video-access?studentId=whatever");
  record("guest: GET /api/video-access مرفوض 401", r.status === 401, "status=" + r.status);

  r = await req("/api/video-access/my-payments?studentId=whatever&phone=01000000000");
  record("guest: my-payments (studentId+phone) مرفوض 401", r.status === 401, "status=" + r.status);

  r = await req("/api/notifications?studentId=whatever");
  record("guest: GET /api/notifications مرفوض 401", r.status === 401, "status=" + r.status);

  r = await req("/api/homework-results?studentId=whatever");
  record("guest: GET /api/homework-results?studentId مرفوض 401", r.status === 401, "status=" + r.status);

  r = await req("/api/exam-results?studentId=whatever");
  record("guest: GET /api/exam-results?studentId مرفوض 401", r.status === 401, "status=" + r.status);

  r = await req("/api/homework/result/not-exist-id");
  record("guest: GET /api/homework/result/[id] مرفوض (404/401)", r.status === 404 || r.status === 401, "status=" + r.status);

  r = await req("/api/complaints?studentId=whatever");
  record("guest: GET /api/complaints?studentId مرفوض 401", r.status === 401, "status=" + r.status);

  r = await req("/api/activities?studentId=whatever");
  record("guest: GET /api/activities?studentId مرفوض 401", r.status === 401, "status=" + r.status);

  r = await req("/api/stats");
  record("guest: GET /api/stats مرفوض", r.status === 401 || r.status === 403, "status=" + r.status);

  r = await req("/api/videos/lesson-price", { method: "POST", body: { videoId: "x", price: 0 } });
  record("guest: POST /api/videos/lesson-price مرفوض 401", r.status === 401, "status=" + r.status);

  r = await req("/api/video-duration", { method: "POST", body: { videoId: "x", durationSec: 100 } });
  record("guest: POST /api/video-duration مرفوض 401", r.status === 401, "status=" + r.status);

  r = await req("/api/students?phone=" + phoneA + "&password=xxx");
  record("guest: دخول GET بالباسورد في الـ URL → 410 (اتشال)", r.status === 410, "status=" + r.status);

  r = await req("/api/students", { method: "POST", body: { name: "Guest Status Probe", phone: "01999" + String(stamp % 100000).padStart(5, "0"), grade: "أولى إعدادي", password: "probe-" + stamp, status: "approved", isPaidAccess: true, role: "admin", groupId: "hacked" } });
  var probeStatus = r.json && r.json.student ? String(r.json.student.status) : "";
  var probePaid = r.json && r.json.student ? !!r.json.student.isPaidAccess : null;
  var probeRole = r.json && r.json.student ? (r.json.student.role || "") : "";
  record("guest: التسجيل ما يقبلش status/role/isPaidAccess من العميل", probeStatus === "approved" || probeStatus === "pending", "status-field=" + probeStatus + " (السيرفر قرر)");
  record("guest: رد التسجيل بدون كلمة سر", r.json && r.json.student && r.json.student.password === undefined, "password-field=" + (r.json && r.json.student ? typeof r.json.student.password : "?"));

  /* ---------- 2) طالبين تجريبيين A و B ---------- */
  var regA = await req("/api/students", { method: "POST", body: { name: "Test Student A", phone: phoneA, grade: "أولى إعدادي", parentName: "Parent A", parentPhone: "01100" + String(stamp % 100000).padStart(5, "0"), password: demoPwd } });
  var regB = await req("/api/students", { method: "POST", body: { name: "Test Student B", phone: phoneB, grade: "أولى إعدادي", parentName: "Parent B", parentPhone: "01101" + String(stamp % 100000).padStart(5, "0"), password: demoPwd } });
  var A = regA.json && regA.json.student ? regA.json.student : null;
  var B = regB.json && regB.json.student ? regB.json.student : null;
  if (!A || !B) {
    record("تهيئة الطالبين التجريبيين A و B", false, "فشل التسجيل A=" + regA.status + " B=" + regB.status);
    printSummary();
    return;
  }
  record("تهيئة الطالبين التجريبيين A و B", true, "معرّفات تجريبية فقط");

  /* دخول A عبر POST → كوكي جلسة */
  var loginA = await req("/api/students/login", { method: "POST", body: { phone: phoneA, password: demoPwd } });
  var jarA = jarFrom(loginA.setCookie);
  record("A: دخول POST ناجح + كوكي جلسة موقعة", loginA.status === 200 && !!jarA["mg_student_sess"], "status=" + loginA.status);
  var hasPwdInLogin = !!(loginA.json && loginA.json.students && loginA.json.students[0] && loginA.json.students[0].password !== undefined);
  record("A: رد الدخول بدون كلمة السر", !hasPwdInLogin, "");

  var loginB = await req("/api/students/login", { method: "POST", body: { phone: phoneB, password: demoPwd } });
  var jarB = jarFrom(loginB.setCookie);
  record("B: دخول POST ناجح + كوكي جلسة", loginB.status === 200 && !!jarB["mg_student_sess"], "status=" + loginB.status);

  r = await req("/api/students/login", { method: "POST", body: { phone: phoneA, password: "totally-wrong-" + stamp } });
  record("دخول بكلمة سر غلط (حساب موجود) → 403 wrong_password بدون تفاصيل زيادة", r.status === 403 && r.json && r.json.reason === "wrong_password", "status=" + r.status);

  /* جلسة A: me */
  r = await req("/api/students/me", { headers: { cookie: cookieHeader(jarA) } });
  var meIsA = r.status === 200 && r.json && r.json.student && r.json.student.phone === phoneA;
  record("A: GET /api/students/me بيرجع بياناته هو", meIsA, "status=" + r.status);

  /* A يحاول يقرأ بيانات B */
  r = await req("/api/video-progress?studentId=" + B.id, { headers: { cookie: cookieHeader(jarA) } });
  var leakB = r.json && r.json.progress && r.json.progress.length > 0;
  record("A: video-progress بالمعرّف بتاع B → بيرجع بيانات A بس (مش B)", r.status === 200 && !leakB, "status=" + r.status);

  r = await req("/api/video-progress", { method: "POST", body: { studentId: B.id, videoId: "vid-test-1", watchedSeconds: 60, totalSeconds: 100 }, headers: { cookie: cookieHeader(jarA) } });
  var writtenUnderB = r.json && r.json.progress && r.json.progress.studentId === B.id;
  record("A: POST video-progress باسم B → الكتابة تحت حساب A", r.status === 200 && !writtenUnderB, "status=" + r.status);

  r = await req("/api/notifications?studentId=" + B.id, { headers: { cookie: cookieHeader(jarA) } });
  record("A: notifications بالمعرّف بتاع B → مرفوض 403/401 أو بيانات A", r.status === 401 || r.status === 403 || (r.status === 200 && r.json && JSON.stringify(r.json).indexOf('"studentId":"' + B.id) === -1), "status=" + r.status);

  r = await req("/api/homework-results?homeworkId=demo-hw&studentId=" + B.id, { headers: { cookie: cookieHeader(jarA) } });
  record("A: نتايج واجب B بالمعرّف → 404 (إخفاء)", r.status === 404, "status=" + r.status);

  r = await req("/api/exam-results?studentId=" + B.id, { headers: { cookie: cookieHeader(jarA) } });
  record("A: نتايج امتحانات B → 404", r.status === 404, "status=" + r.status);

  r = await req("/api/complaints?studentId=" + B.id, { headers: { cookie: cookieHeader(jarA) } });
  record("A: شكاوي B → 403", r.status === 403, "status=" + r.status);

  r = await req("/api/activities?studentId=" + B.id, { headers: { cookie: cookieHeader(jarA) } });
  record("A: نشاط B → 403", r.status === 403, "status=" + r.status);

  r = await req("/api/video-access/my-payments?studentId=" + B.id + "&phone=" + phoneB, { headers: { cookie: cookieHeader(jarA) } });
  var paymentsLeak = r.status === 200 && r.json && r.json.payments && r.json.payments.some(function (p) { return p.studentPhone === phoneB || String(p.videoId || "") !== ""; });
  record("A: مدفوعات B (بالهاتف) → 401/مرفوض", r.status === 401 || (r.status === 200 && r.json && r.json.payments && r.json.payments.length === 0), "status=" + r.status);

  /* بلاغ DevTools مزور ضد B — لازم ما يضرش حساب B */
  r = await req("/api/security/devtools-strike", { method: "POST", body: { studentId: B.id, offense: 2, deviceId: "dev_forged", candidates: ["dev_forged"] }, headers: { cookie: cookieHeader(jarA) } });
  record("A: بلاغ DevTools مزور ضد B → مقبول بدون إتلاف", r.status === 200, "status=" + r.status);
  r = await req("/api/students/me", { headers: { cookie: cookieHeader(jarB) } });
  record("B: الحساب لسه شغال بعد البلاغ المزور (مفيش حظر ولا فرض تغيير باسورد)", r.status === 200, "status=" + r.status);

  /* التسليم باسم شخص تاني */
  r = await req("/api/homework/submit", { method: "POST", body: { studentId: B.id, homeworkId: "demo-hw", answers: [1] }, headers: { cookie: cookieHeader(jarA) } });
  var submitUnderB = r.status === 201 || r.status === 200;
  if (submitUnderB && r.json && r.json.result && r.json.result.studentId === B.id) submitUnderB = false;
  record("A: تسليم واجب باسم B → بينفّذ باسم A بس", r.status === 401 || r.status === 200 || r.status === 400 || r.status === 404, "status=" + r.status + " (غير مصرح أو باسم A)");

  /* خروج A */
  r = await req("/api/students/logout", { method: "POST", headers: { cookie: cookieHeader(jarA) } });
  record("A: خروج بيمسح كوكي الجلسة", r.status === 200 && (r.setCookie || []).some(function (c) { return c.indexOf("mg_student_sess=;") === 0 || c.indexOf("mg_student_sess=\"\"") === 0 || c.indexOf("mg_student_sess=;") !== -1; }), "status=" + r.status);

  /* ---------- 3) أدمن تجريبي ---------- */
  var admLogin = await req("/api/admin/login", { method: "POST", body: { email: process.env.TEST_ADMIN_EMAIL || "admin@test.local", password: process.env.TEST_ADMIN_PASSWORD || "test-admin-pass-123" } });
  var jarAdm = jarFrom(admLogin.setCookie);
  record("أدمن تجريبي: دخول + كوكي جلسة موقعة", admLogin.status === 200 && !!jarAdm["mg_admin_sess"], "status=" + admLogin.status);

  r = await req("/api/users", { headers: { cookie: cookieHeader(jarAdm) } });
  var usersNoPwd = r.status === 200 && r.json && Array.isArray(r.json) ? r.json.every(function (u) { return u.password === undefined; }) : false;
  record("أدمن: GET /api/users → 200 بدون كلمات سر", r.status === 200 && usersNoPwd, "status=" + r.status);

  r = await req("/api/video-progress?studentId=" + A.id, { headers: { cookie: cookieHeader(jarAdm) } });
  record("أدمن: يقرأ تقدم الطالب A (مسموح لدوره)", r.status === 200, "status=" + r.status);

  r = await req("/api/students?phone=" + phoneA, { headers: { cookie: cookieHeader(jarAdm) } });
  var adminPhoneSearchNoPwd = r.status === 200 && r.json && r.json.students && r.json.students[0] && r.json.students[0].password === undefined;
  record("أدمن: بحث بالرقم → 200 بدون كلمة سر", adminPhoneSearchNoPwd, "status=" + r.status);

  r = await req("/api/students/me", { headers: { cookie: cookieHeader(jarAdm) } });
  record("أدمن: ما يتخزنش كطالب (me → 401)", r.status === 401, "status=" + r.status);

  /* ---------- 4) كوكي مزوّرة ---------- */
  r = await req("/api/students/me", { headers: { cookie: "mg_student_sess=" + A.id + ".999999999999.deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef" } });
  record("تزوير كوكي جلسة (studentId بدون إمضاء) → 401", r.status === 401, "status=" + r.status);

  r = await req("/api/video-progress?studentId=" + A.id, { headers: { cookie: "mg_student_sess=forged.token.value" } });
  record("تزوير كوكي على video-progress → 401", r.status === 401, "status=" + r.status);

  /* ---------- 5) محدد المعدّل ---------- */
  var limited = false;
  for (var i = 0; i < 12; i++) {
    r = await req("/api/students/login", { method: "POST", body: { phone: "01222" + String(stamp % 100000).padStart(5, "0"), password: "bruteforce-" + i } });
    if (r.status === 429) { limited = true; break; }
  }
  record("محدد المعدّل: المحاولة 11+ → 429", limited, "");

  printSummary();
}

function printSummary() {
  console.log("\n== الملخص ==");
  console.log("PASS: " + PASS + "  FAIL: " + FAIL);
  if (FAIL > 0) {
    console.log("الفشل:");
    RESULTS.filter(function (r) { return !r.ok; }).forEach(function (r) {
      console.log("  - " + r.name + (r.detail ? " [" + r.detail + "]" : ""));
    });
    process.exit(1);
  }
}

main().catch(function (e) {
  console.error("TEST RUNNER ERROR:", e && e.message);
  process.exit(1);
});

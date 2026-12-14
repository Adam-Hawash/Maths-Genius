import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { notifyStudents } from "@/lib/notify";
import { notifyParentOfPendingReminder } from "@/lib/parent-notify";
/* التحصين v3 (برومبت الأمن الحرفي البند 4): مفيش مفتاح ثابت في الكود —
   المفتاح من متغير البيئة CRON_KEY. من غيره: المسار بيرجّع 403 دايمًا
   (يفشل بأمان). لتفعيل التنبيهات المجدولة: ضبط CRON_KEY في إعدادات
   البيئة وتحديث رابط الكرون في الاستضافة بنفس القيمة. */
var CRON_KEY = String(process.env.CRON_KEY || "");
var MAX_REMINDERS_PER_RUN = 300;
var _rsTableReady = false;
async function ensureReminderSentTable(force) {
  if (_rsTableReady && !force) return;
  try {
    await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS ReminderSent (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL DEFAULT '', itemId TEXT NOT NULL DEFAULT '', studentId TEXT NOT NULL DEFAULT '', sentAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(kind, itemId, studentId))");
    try {
      await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_rs_item ON ReminderSent(kind, itemId)");
    } catch (e) {
    }
    _rsTableReady = true;
  } catch (e) {
    console.error("[cron-reminders] ensure table failed (ignored):", e);
  }
}
async function resolveTargetStudents(kind, item) {
  var parseIds = function(raw) {
    try {
      var arr = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!Array.isArray(arr)) return [];
      var out = [];
      for (var i = 0; i < arr.length; i++) {
        var v = String(arr[i] == null ? "" : arr[i]).trim();
        if (v && out.indexOf(v) === -1) out.push(v);
      }
      return out;
    } catch (e) {
      return [];
    }
  };
  var ids = parseIds(item.targetStudentIds);
  if (ids.length) return ids;
  var gids = parseIds(item.targetGroupIds);
  if (gids.length) {
    try {
      var ph = gids.map(function() {
        return "?";
      }).join(",");
      var rows = await db.$queryRawUnsafe("SELECT id FROM Student WHERE status IN ('approved','paid') AND groupId IN (" + ph + ")", ...gids);
      return (rows || []).map(function(r) {
        return String(r.id);
      });
    } catch (eG) {
    }
  }
  try {
    var gradeRows = await db.$queryRawUnsafe("SELECT id FROM Student WHERE status IN ('approved','paid') AND grade = ?", String(item.grade || ""));
    return (gradeRows || []).map(function(r) {
      return String(r.id);
    });
  } catch (eAll) {
    return [];
  }
}
async function submittedStudentIds(kind, itemId) {
  var out = /* @__PURE__ */ new Set();
  try {
    var table = kind === "exam" ? "ExamResult" : "HomeworkResult";
    var col = kind === "exam" ? "examId" : "homeworkId";
    var rows = await db.$queryRawUnsafe("SELECT studentId FROM " + table + " WHERE " + col + " = ?", String(itemId));
    for (var i = 0; i < (rows || []).length; i++) out.add(String(rows[i].studentId));
  } catch (e) {
  }
  return out;
}
async function remindedStudentIds(kind, itemId) {
  var out = /* @__PURE__ */ new Set();
  try {
    var rows = await db.$queryRawUnsafe("SELECT studentId FROM ReminderSent WHERE kind = ? AND itemId = ?", kind, String(itemId));
    for (var i = 0; i < (rows || []).length; i++) out.add(String(rows[i].studentId));
  } catch (e) {
  }
  return out;
}
async function markRemindedBatch(kind, itemId, studentIds) {
  var CHUNK = 40;
  for (var i = 0; i < studentIds.length; i += CHUNK) {
    var slice = studentIds.slice(i, i + CHUNK);
    var values = [];
    var args = [];
    for (var k = 0; k < slice.length; k++) {
      values.push("(?, ?, ?, CURRENT_TIMESTAMP)");
      args.push(kind, String(itemId), slice[k]);
    }
    try {
      await db.$executeRawUnsafe("INSERT OR IGNORE INTO ReminderSent (kind, itemId, studentId, sentAt) VALUES " + values.join(", "), ...args);
    } catch (e) {
      console.error("[cron-reminders] batch mark failed (ignored):", e);
    }
  }
}
async function sweepKind(kind, deadlineMs) {
  var table = kind === "exam" ? "Exam" : "Homework";
  var out = { items: 0, reminded: 0 };
  var items = [];
  try {
    items = await db.$queryRawUnsafe(
      "SELECT id, title, grade, targetStudentIds, targetGroupIds, scheduledAt FROM " + table + " WHERE createdAt <= datetime('now', '-24 hours') AND (scheduledAt IS NULL OR scheduledAt = '' OR scheduledAt <= datetime('now')) ORDER BY createdAt DESC LIMIT 25"
    );
  } catch (e) {
    console.error("[cron-reminders] fetch " + kind + " failed (ignored):", e);
    return out;
  }
  items = items || [];
  for (var i = 0; i < items.length; i++) {
    if (Date.now() > deadlineMs || out.reminded >= MAX_REMINDERS_PER_RUN) break;
    var item = items[i];
    if (!item || !item.id) continue;
    var targets = await resolveTargetStudents(kind, item);
    if (!targets.length) continue;
    var submitted = await submittedStudentIds(kind, String(item.id));
    var reminded = await remindedStudentIds(kind, String(item.id));
    var pending = [];
    for (var s2 = 0; s2 < targets.length; s2++) {
      var sid = targets[s2];
      if (submitted.has(sid) || reminded.has(sid)) continue;
      pending.push(sid);
    }
    if (!pending.length) continue;
    out.items++;
    var title = String(item.title || (kind === "exam" ? "امتحان" : "واجب"));
    var done = [];
    try {
      var msgTitle = kind === "exam" ? "⏰ تذكير: امتحان «" + title + "» لسه متحلّش — لازم تدخل وتسلّمه" : "⏰ تذكير: واجب «" + title + "» لسه مسلّمش — لازم يتسلم في أقرب وقت";
      var msgBody = kind === "exam" ? "عدى أكتر من 24 ساعة على الامتحان من غير تسليم — دخول من تاب الامتحانات وحلّه دلوقتي" : "عدى أكتر من 24 ساعة على الواجب من غير تسليم — دخول من تاب الواجبات وسلّمه دلوقتي";
      await notifyStudents({ studentIds: pending, type: kind === "exam" ? "exam_reminder" : "homework_reminder", title: msgTitle, body: msgBody });
      done = pending.slice();
    } catch (eN) {
      console.error("[cron-reminders] student notify failed (ignored):", eN);
    }
    var processed = [];
    for (var p2 = 0; p2 < done.length; p2++) {
      if (Date.now() > deadlineMs || out.reminded >= MAX_REMINDERS_PER_RUN) break;
      try {
        await notifyParentOfPendingReminder({ studentId: done[p2], kind: kind === "exam" ? "exam" : "homework", title });
        processed.push(done[p2]);
        out.reminded++;
      } catch (eOne) {
        console.error("[cron-reminders] one reminder failed (ignored):", eOne);
      }
    }
    if (processed.length) await markRemindedBatch(kind, String(item.id), processed);
  }
  return out;
}
export async function GET(request) {
  try {
    var url = new URL(request.url);
    var key = String(url.searchParams.get("key") || "");
    /* فشل بأمان: من غير مفتاح في البيئة المسار مرفوض دايمًا */
    if (!CRON_KEY || key !== CRON_KEY) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 403 });
    }
    await ensureReminderSentTable();
    var deadline = Date.now() + 2e4;
    var hw = await sweepKind("homework", deadline);
    var ex = await sweepKind("exam", deadline);
    return NextResponse.json({
      ok: true,
      ranAt: (/* @__PURE__ */ new Date()).toISOString(),
      homework: hw,
      exam: ex
    });
  } catch (e) {
    console.error("[cron-reminders] run failed:", e);
    return NextResponse.json({ ok: false, error: e && e.message ? e.message : "failed" }, { status: 500 });
  }
}

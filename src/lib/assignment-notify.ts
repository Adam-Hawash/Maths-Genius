import { db } from "@/lib/db";
import { sendParentPush } from "@/lib/push";
import { resolveParentPushIcon, normalizeParentPhone } from "@/lib/parent-notify";
import { notifyStudent } from "@/lib/notify";
var FALLBACK_PLATFORM_NAME = "Maths Genius";
function nid() {
  return "asg" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
function safeDate(v) {
  if (!v) return null;
  try {
    var d = v instanceof Date ? v : new Date(String(v));
    return isNaN(d.getTime()) ? null : d;
  } catch (e) {
    return null;
  }
}
function parseIds(raw) {
  var s = String(raw || "").trim();
  if (!s) return [];
  try {
    var p = JSON.parse(s);
    if (Array.isArray(p)) return p.map(function(x) {
      return String(x == null ? "" : x).trim();
    }).filter(Boolean);
  } catch (e) {
  }
  return s.split(",").map(function(x) {
    return x.trim();
  }).filter(Boolean);
}
var _tablesReady = false;
export async function ensureAssignmentTables(force) {
  if (_tablesReady && !force) return;
  try {
    var pnCols = await db.$queryRawUnsafe("PRAGMA table_info(parent_notifications)");
    var names = (pnCols || []).map(function(c) {
      return String(c && c.name || "").toLowerCase();
    });
    var need = ["id", "parent_id", "student_name", "message", "is_read", "created_at"];
    var shapeOk = need.every(function(n) {
      return names.indexOf(n) !== -1;
    });
    if (names.length > 0 && !shapeOk) {
      console.warn("[assignment-notify] parent_notifications shape mismatch — rebuilding (cols: " + names.join(",") + ")");
      try {
        await db.$executeRawUnsafe("DROP TABLE parent_notifications");
      } catch (eD) {
      }
    }
    await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS parent_notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id TEXT NOT NULL DEFAULT '', student_name TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', is_read INTEGER NOT NULL DEFAULT 0, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
    try {
      await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_pn_parent ON parent_notifications(parent_id, is_read)");
    } catch (e) {
    }
  } catch (e1) {
    console.error("[assignment-notify] ensure parent_notifications failed (ignored):", e1);
  }
  try {
    await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS NotifySweepLog (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
    try {
      await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_nsl_created ON NotifySweepLog(createdAt)");
    } catch (e) {
    }
    try {
      await db.$executeRawUnsafe("DELETE FROM NotifySweepLog WHERE createdAt < datetime('now', '-45 days')");
    } catch (eC) {
    }
  } catch (e2) {
    console.error("[assignment-notify] ensure NotifySweepLog failed (ignored):", e2);
  }
  try {
    var ntCols = await db.$queryRawUnsafe("PRAGMA table_info(Notification)");
    var nNames = (ntCols || []).map(function(c) {
      return String(c && c.name || "").toLowerCase();
    });
    var nNeed = ["id", "studentid", "type", "title", "body", "read", "createdat"];
    var nOk = nNeed.every(function(n) {
      return nNames.indexOf(n) !== -1;
    });
    if (nNames.length > 0 && !nOk) {
      console.warn("[assignment-notify] Notification shape mismatch — rebuilding (cols: " + nNames.join(",") + ")");
      try {
        await db.$executeRawUnsafe("DROP TABLE Notification");
      } catch (eD2) {
      }
    }
    await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS Notification (id TEXT PRIMARY KEY, studentId TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'general', title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', read INTEGER NOT NULL DEFAULT 0, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  } catch (e3) {
    console.error("[assignment-notify] ensure Notification failed (ignored):", e3);
  }
  _tablesReady = true;
}
var _brandName = "";
var _brandAt = 0;
async function platformName() {
  var now = Date.now();
  if (_brandName && now - _brandAt < 6e5) return _brandName;
  try {
    var rows = await db.$queryRawUnsafe("SELECT value FROM SiteConfig WHERE key IN ('site_name','siteName') LIMIT 1");
    rows = rows || [];
    if (rows.length && String(rows[0].value || "").trim()) _brandName = String(rows[0].value).trim();
  } catch (e) {
  }
  if (!_brandName) _brandName = FALLBACK_PLATFORM_NAME;
  _brandAt = now;
  return _brandName;
}
async function sweepDone(key) {
  try {
    var rows = await db.$queryRawUnsafe("SELECT id FROM NotifySweepLog WHERE key = ? LIMIT 1", key);
    return !!(rows && rows.length);
  } catch (e) {
    return false;
  }
}
async function markSweep(key) {
  try {
    await db.$executeRawUnsafe("INSERT OR IGNORE INTO NotifySweepLog (id, key, createdAt) VALUES (?, ?, CURRENT_TIMESTAMP)", nid(), key);
  } catch (e) {
    console.error("[assignment-notify] markSweep failed (ignored):", e);
  }
}
async function collectParentTargets(studentId, parentPhone) {
  var targets = [];
  var pushTarget = function(raw) {
    var n = normalizeParentPhone(String(raw || ""));
    if (n && targets.indexOf(n) === -1) targets.push(n);
  };
  pushTarget(parentPhone);
  try {
    var p1 = await db.$queryRawUnsafe("SELECT phone FROM Parent WHERE studentId = ?", String(studentId));
    p1 = p1 || [];
    for (var i = 0; i < p1.length; i++) pushTarget(p1[i] && p1[i].phone);
  } catch (e1) {
  }
  try {
    var links = await db.$queryRawUnsafe("SELECT parentId FROM ParentStudent WHERE studentId = ?", String(studentId));
    links = links || [];
    for (var j = 0; j < links.length; j++) {
      var pid = links[j] && links[j].parentId ? String(links[j].parentId) : "";
      if (!pid) continue;
      try {
        var pr = await db.$queryRawUnsafe("SELECT phone FROM Parent WHERE id = ? LIMIT 1", pid);
        pr = pr || [];
        if (pr.length) pushTarget(pr[0] && pr[0].phone);
      } catch (e2) {
      }
    }
  } catch (e3) {
  }
  return targets;
}
async function writeParentNotice(parentId, studentName, message, payload) {
  try {
    await db.$executeRawUnsafe(
      "INSERT INTO parent_notifications (parent_id, student_name, message, is_read, created_at) VALUES (?, ?, ?, 0, CURRENT_TIMESTAMP)",
      String(parentId || ""),
      String(studentName || "").slice(0, 120),
      String(message || "")
    );
  } catch (eIns) {
    try {
      await ensureAssignmentTables(true);
      await db.$executeRawUnsafe(
        "INSERT INTO parent_notifications (parent_id, student_name, message, is_read, created_at) VALUES (?, ?, ?, 0, CURRENT_TIMESTAMP)",
        String(parentId || ""),
        String(studentName || "").slice(0, 120),
        String(message || "")
      );
    } catch (eIns2) {
      console.error("[assignment-notify] parent insert failed (ignored):", eIns2);
    }
  }
  try {
    await sendParentPush(String(parentId || ""), payload).catch(function() {
      return { sent: 0, failed: 0 };
    });
  } catch (eP) {
  }
}
async function writeStudentNotice(studentId, type, title, body) {
  try {
    await notifyStudent(studentId, type, title, body);
  } catch (e) {
  }
}
function fmtAr(d) {
  try {
    return d.toLocaleString("ar-EG", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
  } catch (e) {
    return "";
  }
}
var _studentCols = null;
async function studentColumns() {
  if (_studentCols) return _studentCols;
  try {
    var c = await db.$queryRawUnsafe("PRAGMA table_info(Student)");
    _studentCols = (c || []).map(function(x) {
      return String(x && x.name || "");
    });
  } catch (e) {
    _studentCols = [];
  }
  return _studentCols || [];
}
async function assignmentAudience(kind, item) {
  var explicit = parseIds(item.targetStudentIds);
  var groups = parseIds(item.targetGroupIds);
  var rows = [];
  try {
    if (explicit.length > 0 || groups.length > 0) {
      var cols = await studentColumns();
      var hasGroup = cols.indexOf("groupId") !== -1;
      var hasPhone = cols.indexOf("parentPhone") !== -1;
      var conds = [];
      var args = [];
      if (explicit.length > 0) {
        conds.push("id IN (" + explicit.map(function() {
          return "?";
        }).join(",") + ")");
        for (var i = 0; i < explicit.length; i++) args.push(explicit[i]);
      }
      if (groups.length > 0 && hasGroup) {
        conds.push("groupId IN (" + groups.map(function() {
          return "?";
        }).join(",") + ")");
        for (var g = 0; g < groups.length; g++) args.push(groups[g]);
      }
      if (conds.length === 0) conds.push("1=0");
      rows = await db.$queryRawUnsafe("SELECT id, name" + (hasPhone ? ", parentPhone" : ", '' as parentPhone") + " FROM Student WHERE status IN ('approved','paid','active') AND (" + conds.join(" OR ") + ")", ...args);
    } else {
      var cols2 = await studentColumns();
      var hasPhone2 = cols2.indexOf("parentPhone") !== -1;
      rows = await db.$queryRawUnsafe("SELECT id, name" + (hasPhone2 ? ", parentPhone" : ", '' as parentPhone") + " FROM Student WHERE status IN ('approved','paid','active') AND grade = ?", String(item.grade || ""));
    }
  } catch (eQ) {
    console.error("[assignment-notify] audience query failed (ignored):", eQ);
    rows = [];
  }
  return (rows || []).map(function(r) {
    return { id: String(r.id), name: String(r.name || ""), parentPhone: String(r.parentPhone || "") };
  });
}
async function submittedSet(kind, itemId) {
  var out = /* @__PURE__ */ new Set();
  try {
    var tbl = kind === "exam" ? "ExamResult" : "HomeworkResult";
    var fk = kind === "exam" ? "examId" : "homeworkId";
    var rows = await db.$queryRawUnsafe("SELECT studentId FROM " + tbl + " WHERE " + fk + " = ?", String(itemId));
    rows = rows || [];
    for (var i = 0; i < rows.length; i++) out.add(String(rows[i].studentId));
  } catch (e) {
  }
  return out;
}
export async function notifyAssignmentPosted(opts) {
  try {
    if (!opts || !opts.id) return;
    await ensureAssignmentTables();
    var key = "posted:" + opts.kind + ":" + String(opts.id);
    if (await sweepDone(key)) return;
    var audience = await assignmentAudience(opts.kind, {
      grade: opts.grade,
      targetStudentIds: opts.targetStudentIds || "",
      targetGroupIds: opts.targetGroupIds || ""
    });
    if (!audience.length) return;
    var brand = await platformName();
    var icon = "/push-icon.png";
    try {
      icon = await resolveParentPushIcon();
    } catch (eI) {
    }
    var endD = safeDate(opts.endsAt);
    for (var i = 0; i < audience.length; i++) {
      var stu = audience[i];
      var targets = await collectParentTargets(stu.id, stu.parentPhone);
      if (!targets.length) continue;
      var message;
      var pushTitle;
      var pushBody;
      if (opts.kind === "exam") {
        if (endD) {
          message = [
            "⏰ امتحان جديد من منصة " + brand,
            "الطالب/ة: " + (stu.name || "ابنك"),
            "نزل امتحان «" + String(opts.title) + "»",
            "متاح لحد: " + fmtAr(endD),
            "",
            "افتح حساب ولي الأمر وتابع إن ابنك يحل قبل الوقت يخلص.",
            brand
          ].join("\n");
          pushTitle = "⏰ امتحان جديد — " + brand;
          pushBody = "نزل امتحان «" + String(opts.title) + "» على " + (stu.name || "ابنك") + " — متاح لحد " + fmtAr(endD);
        } else {
          message = [
            "📝 امتحان جديد من منصة " + brand,
            "الطالب/ة: " + (stu.name || "ابنك"),
            "نزل امتحان «" + String(opts.title) + "»",
            "",
            "يا ريت ابنك يدخل يحله في أقرب وقت — تقدر تتابع من حساب ولي الأمر.",
            brand
          ].join("\n");
          pushTitle = "📝 امتحان جديد — " + brand;
          pushBody = "نزل امتحان «" + String(opts.title) + "» على " + (stu.name || "ابنك") + " — يا ريت يحله في أقرب وقت";
        }
      } else {
        message = [
          "📚 واجب جديد من منصة " + brand,
          "الطالب/ة: " + (stu.name || "ابنك"),
          "نزل واجب «" + String(opts.title) + "»",
          "",
          "يا ريت ابنك يدخل يحله ويسلّمه في أقرب وقت — تقدر تتابع من حساب ولي الأمر.",
          brand
        ].join("\n");
        pushTitle = "📚 واجب جديد — " + brand;
        pushBody = "نزل واجب «" + String(opts.title) + "» على " + (stu.name || "ابنك") + " — يا ريت يحله ويسلّمه";
      }
      var payload = { title: pushTitle, body: pushBody, url: "/#parent-login", tag: "asg-posted-" + opts.kind, icon };
      for (var t = 0; t < targets.length; t++) {
        await writeParentNotice(targets[t], stu.name, message, payload);
      }
    }
    await markSweep(key);
  } catch (e) {
    console.error("[assignment-notify] posted notify failed (ignored):", e);
  }
}
var _lastSweepAt = 0;
var _sweeping = false;
var SWEEP_MAX_ITEMS = 3;
var SWEEP_MAX_NOTIFS = 120;
export async function sweepAssignmentNotifications(opts) {
  var out = { posted: 0, due24: 0, overdue: 0, skipped: false, budgetReached: false };
  try {
    var now = Date.now();
    if (!opts || !opts.force) {
      if (_sweeping || now - _lastSweepAt < 45e3) {
        out.skipped = true;
        return out;
      }
    }
    _sweeping = true;
    _lastSweepAt = now;
    await ensureAssignmentTables();
    var notifs = 0;
    var budgetHit = function() {
      if (notifs >= SWEEP_MAX_NOTIFS) {
        out.budgetReached = true;
        return true;
      }
      return false;
    };
    var icon = "/push-icon.png";
    try {
      icon = await resolveParentPushIcon();
    } catch (eI) {
    }
    var brand = await platformName();
    var since = new Date(now - 14 * 24 * 3600 * 1e3).toISOString();
    var examHasEndsAt = false;
    var examHasScheduled = false;
    var hwHasScheduled = false;
    var examHasTarget = false;
    var hwHasTarget = false;
    try {
      var ec = await db.$queryRawUnsafe("PRAGMA table_info(Exam)");
      var eNames = (ec || []).map(function(c) {
        return String(c && c.name || "");
      });
      examHasEndsAt = eNames.indexOf("endsAt") !== -1;
      examHasScheduled = eNames.indexOf("scheduledAt") !== -1;
      examHasTarget = eNames.indexOf("targetStudentIds") !== -1;
    } catch (e) {
    }
    try {
      var hc = await db.$queryRawUnsafe("PRAGMA table_info(Homework)");
      var hNames = (hc || []).map(function(c) {
        return String(c && c.name || "");
      });
      hwHasScheduled = hNames.indexOf("scheduledAt") !== -1;
      hwHasTarget = hNames.indexOf("targetStudentIds") !== -1;
    } catch (e) {
    }
    var items = [];
    try {
      var eSel = "id, title, grade, createdAt" + (examHasEndsAt ? ", endsAt" : "") + (examHasScheduled ? ", scheduledAt" : "") + (examHasTarget ? ", targetStudentIds, targetGroupIds" : "");
      var eRows = await db.$queryRawUnsafe("SELECT " + eSel + " FROM Exam WHERE createdAt >= ?", since);
      for (var ei = 0; ei < (eRows || []).length; ei++) items.push(Object.assign({ kind: "exam" }, eRows[ei]));
    } catch (eE) {
      console.error("[assignment-notify] exam sweep query failed (ignored):", eE);
    }
    try {
      var hSel = "id, title, grade, createdAt" + (hwHasScheduled ? ", scheduledAt" : "") + (hwHasTarget ? ", targetStudentIds, targetGroupIds" : "");
      var hRows = await db.$queryRawUnsafe("SELECT " + hSel + " FROM Homework WHERE createdAt >= ?", since);
      for (var hi = 0; hi < (hRows || []).length; hi++) items.push(Object.assign({ kind: "homework" }, hRows[hi]));
    } catch (eH) {
      console.error("[assignment-notify] homework sweep query failed (ignored):", eH);
    }
    items.sort(function(a, b) {
      return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
    });
    if (items.length > 60) items = items.slice(0, 60);
    for (var k = 0; k < items.length && k < SWEEP_MAX_ITEMS; k++) {
      var it = items[k];
      if (!it || !it.id) continue;
      var kind = it.kind === "exam" ? "exam" : "homework";
      var label = kind === "exam" ? "امتحان" : "واجب";
      var emoji = kind === "exam" ? "📝" : "📚";
      var created = safeDate(it.createdAt);
      if (!created) continue;
      var scheduled = safeDate(it.scheduledAt);
      if (scheduled && scheduled.getTime() > now) continue;
      var endsAt = safeDate(it.endsAt);
      var endMs = endsAt ? endsAt.getTime() : 0;
      var audience = await assignmentAudience(kind, it);
      if (!audience.length) continue;
      var done = await submittedSet(kind, String(it.id));
      if (kind === "exam" && endMs > now && endMs - now <= 24 * 3600 * 1e3) {
        for (var s1 = 0; s1 < audience.length; s1++) {
          var st1 = audience[s1];
          if (done.has(st1.id)) continue;
          var k1 = "due24:exam:" + String(it.id) + ":" + st1.id;
          if (await sweepDone(k1)) continue;
          var msg1 = [
            "⚠️ تحذير من منصة " + brand,
            "الطالب/ة: " + (st1.name || "ابنك"),
            "امتحان «" + String(it.title) + "» فاضل عليه أقل من 24 ساعة",
            "الوقت بيخلص: " + fmtAr(endsAt),
            "",
            "ابنك لسه ما حلهوش — افتح المنصة يحل بسرعة قبل الوقت يخلص.",
            brand
          ].join("\n");
          var pay1 = {
            title: "⚠️ امتحان فاضل عليه 24 ساعة — " + brand,
            body: "امتحان «" + String(it.title) + "» فاضل عليه أقل من 24 ساعة و" + (st1.name || "ابنك") + " ما حلهوش — يلا يدخل يحل بسرعة",
            url: "/#parent-login",
            tag: "asg-due24-exam",
            icon
          };
          var t1 = await collectParentTargets(st1.id, st1.parentPhone);
          for (var x1 = 0; x1 < t1.length; x1++) await writeParentNotice(t1[x1], st1.name, msg1, pay1);
          await writeStudentNotice(st1.id, "exam", "⚠️ امتحان «" + String(it.title) + "» فاضل عليه أقل من 24 ساعة", "يلا ادخل وحل بسرعة قبل الوقت يخلص (" + fmtAr(endsAt) + ")");
          await markSweep(k1);
          out.due24++;
          notifs++;
          if (budgetHit()) return out;
        }
      }
      if (kind === "exam" && endMs > 0 && now >= endMs) {
        for (var s2 = 0; s2 < audience.length; s2++) {
          var st2 = audience[s2];
          if (done.has(st2.id)) continue;
          var k2 = "overdl:exam:" + String(it.id) + ":" + st2.id;
          if (await sweepDone(k2)) continue;
          var msg2 = [
            "⛔ تنبيه من منصة " + brand,
            "الطالب/ة: " + (st2.name || "ابنك"),
            "وقت امتحان «" + String(it.title) + "» خلص وما حلهوش",
            "الوقت كان بيخلص: " + fmtAr(endsAt),
            "",
            "كلمني لو فيه ظرف معين — وتابع باقي الامتحانات قبل ما وقتها يخلص.",
            brand
          ].join("\n");
          var pay2 = {
            title: "⛔ وقت الامتحان خلص — " + brand,
            body: "وقت امتحان «" + String(it.title) + "» خلص و" + (st2.name || "ابنك") + " ما حلهوش",
            url: "/#parent-login",
            tag: "asg-overdl-exam",
            icon
          };
          var t2 = await collectParentTargets(st2.id, st2.parentPhone);
          for (var x2 = 0; x2 < t2.length; x2++) await writeParentNotice(t2[x2], st2.name, msg2, pay2);
          await writeStudentNotice(st2.id, "exam", "⛔ وقت امتحان «" + String(it.title) + "» خلص وما حليتش", "المرة الجاية يلا تدخل تحل قبل الوقت يخلص");
          await markSweep(k2);
          out.overdue++;
          notifs++;
          if (budgetHit()) return out;
        }
        continue;
      }
      if (!(kind === "exam" && endMs > 0) && now - created.getTime() >= 24 * 3600 * 1e3) {
        for (var s3 = 0; s3 < audience.length; s3++) {
          var st3 = audience[s3];
          if (done.has(st3.id)) continue;
          var k3 = "over24:" + kind + ":" + String(it.id) + ":" + st3.id;
          if (await sweepDone(k3)) continue;
          var msg3 = [
            "⏰ تنبيه من منصة " + brand,
            "الطالب/ة: " + (st3.name || "ابنك"),
            label + " «" + String(it.title) + "» نزل من أكتر من 24 ساعة",
            "ولسه ما حلهوش لحد دلوقتي",
            "",
            "يا ريت تفتكر ابنك يدخل المنصة يحله في أقرب وقت.",
            brand
          ].join("\n");
          var pay3 = {
            title: "⏰ " + label + " ما اتحلش من 24 ساعة — " + brand,
            body: label + " «" + String(it.title) + "» نزل من أكتر من 24 ساعة و" + (st3.name || "ابنك") + " ما حلهوش",
            url: "/#parent-login",
            tag: "asg-over24-" + kind,
            icon
          };
          var t3 = await collectParentTargets(st3.id, st3.parentPhone);
          for (var x3 = 0; x3 < t3.length; x3++) await writeParentNotice(t3[x3], st3.name, msg3, pay3);
          await writeStudentNotice(st3.id, kind, emoji + " " + label + " «" + String(it.title) + "» نزل من أكتر من 24 ساعة وما حليتوش", "يلا ادخل حله دلوقتي قبل ما تتراكم عليك");
          await markSweep(k3);
          out.overdue++;
          notifs++;
          if (budgetHit()) return out;
        }
      }
    }
    return out;
  } catch (e) {
    console.error("[assignment-notify] sweep failed (ignored):", e);
    return out;
  } finally {
    _sweeping = false;
  }
}

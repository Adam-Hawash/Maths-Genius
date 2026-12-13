import { db } from "@/lib/db";
import { gradeVariants } from "@/lib/grade-names";
import { sendParentPush } from "@/lib/push";
export const PARENT_EXAM_TEMPLATE = [
  "🎓 متابعة من منصة Maths Genius",
  "الطالب/ة: {student}",
  "سلّم امتحان «{title}»",
  "الدرجة: {score} من {max} — النسبة {percent}%",
  "",
  "تقدر تشوف التفاصيل الكاملة وإجابات ابنك من حساب ولي الأمر في المنصة.",
  "Mr.Wael Khodair"
].join("\n");
export const PARENT_HOMEWORK_TEMPLATE = [
  "📝 متابعة من منصة Maths Genius",
  "الطالب/ة: {student}",
  "سلّم واجب «{title}»",
  "الدرجة: {score} من {max} — النسبة {percent}%",
  "",
  "تقدر تشوف التفاصيل الكاملة وإجابات ابنك من حساب ولي الأمر في المنصة.",
  "Mr.Wael Khodair"
].join("\n");
export const PARENT_PUSH_EXAM_TITLE = "🔔 متابعة من منصة Math Genius";
export const PARENT_PUSH_HOMEWORK_TITLE = "📝 متابعة من منصة Math Genius";
export const PARENT_PUSH_EXAM_BODY = "الطالب/ة {student} سلّم امتحان «{title}» — الدرجة: {score} من {max} ({percent}%)";
export const PARENT_PUSH_HOMEWORK_BODY = "الطالب/ة {student} سلّم واجب «{title}» — الدرجة: {score} من {max} ({percent}%)";
export const PARENT_SUBMIT_EXAM_TEMPLATE = [
  "📥 تسليم جديد من منصة Maths Genius",
  "الطالب/ة: {student}",
  "سلّم امتحان «{title}» للتو",
  "",
  "التصحيح جاري دلوقتي — إشعار الدرجة هيوصلك في رسالة تانية حال ما يخلص.",
  "Mr.Wael Khodair"
].join("\n");
export const PARENT_SUBMIT_HOMEWORK_TEMPLATE = [
  "📥 تسليم جديد من منصة Maths Genius",
  "الطالب/ة: {student}",
  "سلّم واجب «{title}» للتو",
  "",
  "التصحيح جاري دلوقتي — إشعار الدرجة هيوصلك في رسالة تانية حال ما يخلص.",
  "Mr.Wael Khodair"
].join("\n");
export const PARENT_PUSH_SUBMIT_EXAM_TITLE = "📥 تسليم جديد — Math Genius";
export const PARENT_PUSH_SUBMIT_HOMEWORK_TITLE = "📥 تسليم جديد — Math Genius";
export const PARENT_PUSH_SUBMIT_EXAM_BODY = "الطالب/ة {student} سلّم امتحان «{title}» — التصحيح جاري وإشعار الدرجة جاي";
export const PARENT_PUSH_SUBMIT_HOMEWORK_BODY = "الطالب/ة {student} سلّم واجب «{title}» — التصحيح جاري وإشعار الدرجة جاي";
export const PARENT_ASSIGN_EXAM_TEMPLATE = [
  "📢 امتحان جديد لابنك — منصة Maths Genius",
  "الطالب/ة: {student}",
  "اتضاف امتحان جديد: «{title}»",
  "",
  "شجّع ابنك يدخل المنصة ويحل الامتحان بدري قبل ميعاده.",
  "Mr.Wael Khodair"
].join("\n");
export const PARENT_ASSIGN_HOMEWORK_TEMPLATE = [
  "📚 واجب جديد لابنك — منصة Maths Genius",
  "الطالب/ة: {student}",
  "اتضاف واجب جديد: «{title}»",
  "",
  "شجّع ابنك يدخل المنصة ويحل الواجب بدري قبل ميعاد التسليم.",
  "Mr.Wael Khodair"
].join("\n");
export const PARENT_PUSH_ASSIGN_EXAM_TITLE = "📢 امتحان جديد لابنك — Math Genius";
export const PARENT_PUSH_ASSIGN_HOMEWORK_TITLE = "📚 واجب جديد لابنك — Math Genius";
export const PARENT_PUSH_ASSIGN_EXAM_BODY = "الطالب/ة {student} عليه امتحان جديد: «{title}» — شجّعه يحله بدري";
export const PARENT_PUSH_ASSIGN_HOMEWORK_BODY = "الطالب/ة {student} عليه واجب جديد: «{title}» — شجّعه يحله بدري";
export const PARENT_REMIND_EXAM_TEMPLATE = [
  "⏰ تذكير — امتحان لسه متحلّش — منصة Maths Genius",
  "الطالب/ة: {student}",
  "امتحان «{title}» عليه أكتر من 24 ساعة ولسه متحلّش",
  "",
  "لزم يحل الامتحان ويسلّمه — تقدر تتابع من حساب ولي الأمر.",
  "Mr.Wael Khodair"
].join("\n");
export const PARENT_REMIND_HOMEWORK_TEMPLATE = [
  "⏰ تذكير — واجب لسه مسلّمش — منصة Maths Genius",
  "الطالب/ة: {student}",
  "الواجب «{title}» عليه أكتر من 24 ساعة ولسه مسلّمش",
  "",
  "لازم يتسلم في أقرب وقت — تقدر تتابع من حساب ولي الأمر.",
  "Mr.Wael Khodair"
].join("\n");
export const PARENT_PUSH_REMIND_EXAM_TITLE = "⏰ امتحان لسه متحلّش — Math Genius";
export const PARENT_PUSH_REMIND_HOMEWORK_TITLE = "⏰ واجب لسه مسلّمش — Math Genius";
export const PARENT_PUSH_REMIND_EXAM_BODY = "الطالب/ة {student} لسه ما حلّش امتحان «{title}» من أكتر من 24 ساعة — لزم يتسلم";
export const PARENT_PUSH_REMIND_HOMEWORK_BODY = "الطالب/ة {student} لسه ما سلمّش واجب «{title}» من أكتر من 24 ساعة — لازم يتسلم";
function isValidNotifIcon(p) {
  if (!p) return false;
  if (/\.svg(\?.*)?$/i.test(p)) return false;
  return /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(p);
}
var _pushIcon = "";
export async function resolveParentPushIcon() {
  if (_pushIcon) return _pushIcon;
  try {
    var rows = await db.$queryRawUnsafe("SELECT key, value FROM SiteConfig WHERE key IN ('favicon_url','site_logo')");
    rows = rows || [];
    var v = "";
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i] && rows[i].key) === "favicon_url") {
        v = String(rows[i] && rows[i].value || "");
        break;
      }
    }
    if (!isValidNotifIcon(v)) {
      v = "";
      for (var j = 0; j < rows.length; j++) {
        if (String(rows[j] && rows[j].key) === "site_logo") {
          v = String(rows[j] && rows[j].value || "");
          break;
        }
      }
    }
    if (isValidNotifIcon(v)) _pushIcon = v;
  } catch (e) {
  }
  if (!_pushIcon) _pushIcon = "/push-icon.png";
  return _pushIcon;
}
export async function buildParentSubmitPushPayload(kind, studentName, title) {
  var t = kind === "exam" ? PARENT_PUSH_SUBMIT_EXAM_TITLE : PARENT_PUSH_SUBMIT_HOMEWORK_TITLE;
  var b = kind === "exam" ? PARENT_PUSH_SUBMIT_EXAM_BODY : PARENT_PUSH_SUBMIT_HOMEWORK_BODY;
  var body = String(b).split("{student}").join(String(studentName || "الطالب")).split("{title}").join(String(title || ""));
  var icon = "/push-icon.png";
  try {
    icon = await resolveParentPushIcon();
  } catch (e) {
  }
  return {
    title: String(t),
    body,
    url: "/#parent-login",
    tag: "parent-" + kind + "-sub",
    icon
  };
}
export async function buildParentPushPayload(kind, studentName, title, score, maxScore) {
  var s = Number(score) || 0;
  var m = Number(maxScore) || 0;
  var pct = m > 0 ? Math.round(s / m * 100) : 0;
  var t = kind === "exam" ? PARENT_PUSH_EXAM_TITLE : PARENT_PUSH_HOMEWORK_TITLE;
  var b = kind === "exam" ? PARENT_PUSH_EXAM_BODY : PARENT_PUSH_HOMEWORK_BODY;
  var body = String(b).split("{student}").join(String(studentName || "الطالب")).split("{title}").join(String(title || "")).split("{score}").join(String(s)).split("{max}").join(String(m)).split("{percent}").join(String(pct));
  var icon = "/push-icon.png";
  try {
    icon = await resolveParentPushIcon();
  } catch (e) {
  }
  return {
    title: String(t),
    body,
    url: "/#parent-login",
    /* ضغطة الإشعار بتفتح شاشة دخول ولي الأمر */
    tag: "parent-" + kind,
    icon
  };
}
export function buildParentSubmitMessage(kind, studentName, title) {
  var tpl = kind === "exam" ? PARENT_SUBMIT_EXAM_TEMPLATE : PARENT_SUBMIT_HOMEWORK_TEMPLATE;
  return String(tpl).split("{student}").join(String(studentName || "الطالب")).split("{title}").join(String(title || ""));
}
export function buildParentMessage(kind, studentName, title, score, maxScore) {
  var s = Number(score) || 0;
  var m = Number(maxScore) || 0;
  var pct = m > 0 ? Math.round(s / m * 100) : 0;
  var tpl = kind === "exam" ? PARENT_EXAM_TEMPLATE : PARENT_HOMEWORK_TEMPLATE;
  return String(tpl).split("{student}").join(String(studentName || "الطالب")).split("{title}").join(String(title || "")).split("{score}").join(String(s)).split("{max}").join(String(m)).split("{percent}").join(String(pct));
}
export function normalizeParentPhone(raw) {
  var t = String(raw || "");
  t = t.replace(/[٠-٩]/g, function(d) {
    return String("٠١٢٣٤٥٦٧٨٩".indexOf(d));
  });
  t = t.replace(/[۰-۹]/g, function(d) {
    return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  });
  var digits = t.replace(/[^0-9]/g, "");
  if (digits.length === 12 && digits.indexOf("20") === 0) digits = "0" + digits.slice(2);
  else if (digits.length > 11) digits = digits.slice(digits.length - 11);
  else if (digits.length === 10 && digits.indexOf("1") === 0) digits = "0" + digits;
  return digits.length === 11 && digits.charAt(0) === "0" ? digits : "";
}
var _pnTableReady = false;
export async function ensureParentNotificationsTable(force) {
  if (_pnTableReady && !force) return;
  try {
    await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS parent_notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id TEXT NOT NULL DEFAULT '', student_name TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', is_read INTEGER NOT NULL DEFAULT 0, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
    try {
      await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_pn_parent ON parent_notifications(parent_id, is_read)");
    } catch (e) {
    }
    try {
      await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_pn_created ON parent_notifications(created_at)");
    } catch (e) {
    }
    _pnTableReady = true;
  } catch (e) {
    console.error("[parent-notify] ensure table failed (ignored):", e);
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
async function dispatchParentNotice(targets, studentName, message, payload) {
  for (var k = 0; k < targets.length; k++) {
    try {
      await db.$executeRawUnsafe(
        "INSERT INTO parent_notifications (parent_id, student_name, message, is_read, created_at) VALUES (?, ?, ?, 0, CURRENT_TIMESTAMP)",
        targets[k],
        studentName.slice(0, 120),
        message
      );
    } catch (eIns) {
      try {
        await ensureParentNotificationsTable(true);
        await db.$executeRawUnsafe(
          "INSERT INTO parent_notifications (parent_id, student_name, message, is_read, created_at) VALUES (?, ?, ?, 0, CURRENT_TIMESTAMP)",
          targets[k],
          studentName.slice(0, 120),
          message
        );
      } catch (eIns2) {
        console.error("[parent-notify] insert failed (ignored):", eIns2);
      }
    }
  }
  try {
    var pushOut = await Promise.all(targets.map(function(t) {
      return sendParentPush(t, payload).catch(function() {
        return { sent: 0, failed: 0 };
      });
    }));
    for (var w = 0; w < pushOut.length; w++) {
      var pr = pushOut[w];
      if (pr && pr.failed > 0) {
        console.error("[parent-notify] push failed for some devices (ignored): sent=" + pr.sent + " failed=" + pr.failed);
      }
    }
  } catch (ePush) {
    console.error("[parent-notify] push send error (ignored):", ePush);
  }
}
export async function notifyParentsOfResult(opts) {
  try {
    if (!opts || !opts.studentId) return;
    await ensureParentNotificationsTable();
    var stu = await db.$queryRawUnsafe("SELECT name, parentPhone FROM Student WHERE id = ? LIMIT 1", String(opts.studentId));
    stu = stu || [];
    if (!stu.length) return;
    var studentName = String(stu[0].name || "");
    var targets = await collectParentTargets(String(opts.studentId), String(stu[0].parentPhone || ""));
    if (!targets.length) return;
    var message = buildParentMessage(opts.kind, studentName, opts.title, opts.score, opts.maxScore);
    var payload = await buildParentPushPayload(opts.kind, studentName, opts.title, opts.score, opts.maxScore);
    await dispatchParentNotice(targets, studentName, message, payload);
  } catch (e) {
    console.error("[parent-notify] failed (ignored):", e);
  }
}
export async function notifyParentsOfSubmission(opts) {
  try {
    if (!opts || !opts.studentId) return;
    await ensureParentNotificationsTable();
    var stu = await db.$queryRawUnsafe("SELECT name, parentPhone FROM Student WHERE id = ? LIMIT 1", String(opts.studentId));
    stu = stu || [];
    if (!stu.length) return;
    var studentName = String(stu[0].name || "");
    var targets = await collectParentTargets(String(opts.studentId), String(stu[0].parentPhone || ""));
    if (!targets.length) return;
    var message = buildParentSubmitMessage(opts.kind, studentName, opts.title);
    var payload = await buildParentSubmitPushPayload(opts.kind, studentName, opts.title);
    await dispatchParentNotice(targets, studentName, message, payload);
  } catch (e) {
    console.error("[parent-notify] submission notify failed (ignored):", e);
  }
}
function fillTpl(tpl, studentName, title) {
  return String(tpl).split("{student}").join(String(studentName || "الطالب")).split("{title}").join(String(title || ""));
}
export async function notifyParentsOfAssignment(opts) {
  try {
    if (!opts || !opts.studentId) return;
    await ensureParentNotificationsTable();
    var stu = await db.$queryRawUnsafe("SELECT name, parentPhone FROM Student WHERE id = ? LIMIT 1", String(opts.studentId));
    stu = stu || [];
    if (!stu.length) return;
    var studentName = String(stu[0].name || "");
    var targets = await collectParentTargets(String(opts.studentId), String(stu[0].parentPhone || ""));
    if (!targets.length) return;
    var tpl = opts.kind === "exam" ? PARENT_ASSIGN_EXAM_TEMPLATE : PARENT_ASSIGN_HOMEWORK_TEMPLATE;
    var pTitle = opts.kind === "exam" ? PARENT_PUSH_ASSIGN_EXAM_TITLE : PARENT_PUSH_ASSIGN_HOMEWORK_TITLE;
    var pBody = opts.kind === "exam" ? PARENT_PUSH_ASSIGN_EXAM_BODY : PARENT_PUSH_ASSIGN_HOMEWORK_BODY;
    var message = fillTpl(tpl, studentName, opts.title);
    var icon = "/push-icon.png";
    try {
      icon = await resolveParentPushIcon();
    } catch (e) {
    }
    var payload = { title: String(pTitle), body: fillTpl(pBody, studentName, opts.title), url: "/#parent-login", tag: "parent-assign-" + opts.kind, icon };
    await dispatchParentNotice(targets, studentName, message, payload);
  } catch (e) {
    console.error("[parent-notify] assignment notify failed (ignored):", e);
  }
}
export async function notifyParentOfPendingReminder(opts) {
  try {
    if (!opts || !opts.studentId) return;
    await ensureParentNotificationsTable();
    var stu = await db.$queryRawUnsafe("SELECT name, parentPhone FROM Student WHERE id = ? LIMIT 1", String(opts.studentId));
    stu = stu || [];
    if (!stu.length) return;
    var studentName = String(stu[0].name || "");
    var targets = await collectParentTargets(String(opts.studentId), String(stu[0].parentPhone || ""));
    if (!targets.length) return;
    var tpl = opts.kind === "exam" ? PARENT_REMIND_EXAM_TEMPLATE : PARENT_REMIND_HOMEWORK_TEMPLATE;
    var pTitle = opts.kind === "exam" ? PARENT_PUSH_REMIND_EXAM_TITLE : PARENT_PUSH_REMIND_HOMEWORK_TITLE;
    var pBody = opts.kind === "exam" ? PARENT_PUSH_REMIND_EXAM_BODY : PARENT_PUSH_REMIND_HOMEWORK_BODY;
    var message = fillTpl(tpl, studentName, opts.title);
    var icon = "/push-icon.png";
    try {
      icon = await resolveParentPushIcon();
    } catch (e) {
    }
    var payload = { title: String(pTitle), body: fillTpl(pBody, studentName, opts.title), url: "/#parent-login", tag: "parent-remind-" + opts.kind, icon };
    await dispatchParentNotice(targets, studentName, message, payload);
  } catch (e) {
    console.error("[parent-notify] reminder notify failed (ignored):", e);
  }
}
export async function notifyParentsOfPayment(opts) {
  try {
    if (!opts || !opts.studentId) return;
    await ensureParentNotificationsTable();
    var studentName = "";
    try {
      var stu = await db.$queryRawUnsafe("SELECT name FROM Student WHERE id = ? LIMIT 1", String(opts.studentId));
      stu = stu || [];
      if (stu.length) studentName = String(stu[0].name || "");
    } catch (eS) {
    }
    var targets = await collectParentTargets(String(opts.studentId), "");
    if (!targets.length) return;
    var amount = String(opts.amount || "");
    var method = String(opts.method || "");
    var message = opts.approved ? "تم قبول دفع ابنك" + (studentName ? " (" + studentName + ")" : "") + (amount ? " بمبلغ " + amount + " جنيه" : "") + (method ? " عن طريق " + method : "") + " — المحتوى المدفوع بقى متاح لحسابه." : "اترفض دفع ابنك" + (studentName ? " (" + studentName + ")" : "") + (amount ? " بمبلغ " + amount + " جنيه" : "") + " — كلم المستر لو حابب تراجع معاه.";
    var icon = "/push-icon.png";
    try {
      icon = await resolveParentPushIcon();
    } catch (eI) {
    }
    await dispatchParentNotice(targets, studentName || "ولي الأمر", message, {
      title: opts.approved ? "✅ تم قبول الدفع" : "❌ الدفع اترفض",
      body: message,
      url: "/#parent-login",
      tag: "parent-payment-" + (opts.approved ? "ok" : "no") + "-" + Date.now(),
      icon
    });
  } catch (e) {
    console.error("[parent-notify] payment notify failed (ignored):", e);
  }
}
export async function notifyParentsOfNewContent(opts) {
  try {
    if (!opts || !opts.title) return;
    await ensureParentNotificationsTable();
    var ids = Array.isArray(opts.studentIds) ? opts.studentIds.filter(Boolean) : [];
    if (ids.length === 0 && opts.grade) {
      try {
        var vs = gradeVariants(String(opts.grade));
        var ph = vs.map(function() {
          return "?";
        }).join(",");
        var rowsG = await db.$queryRawUnsafe(
          "SELECT id FROM Student WHERE status IN ('approved','paid','active') AND grade IN (" + ph + ")",
          ...vs
        );
        ids = (rowsG || []).map(function(r) {
          return String(r.id);
        });
      } catch (eG) {
        ids = [];
      }
    }
    if (ids.length === 0) return;
    var targets = [];
    var pushTarget = function(raw) {
      var n = normalizeParentPhone(String(raw || ""));
      if (n && targets.indexOf(n) === -1) targets.push(n);
    };
    var CHUNK = 60;
    for (var ci = 0; ci < ids.length; ci += CHUNK) {
      var slice = ids.slice(ci, ci + CHUNK);
      var ph2 = slice.map(function() {
        return "?";
      }).join(",");
      try {
        var s1 = await db.$queryRawUnsafe("SELECT id, parentPhone FROM Student WHERE id IN (" + ph2 + ")", ...slice);
        for (var a = 0; a < (s1 || []).length; a++) pushTarget(s1[a] && s1[a].parentPhone);
      } catch (e1) {
      }
      try {
        var s2 = await db.$queryRawUnsafe("SELECT phone FROM Parent WHERE studentId IN (" + ph2 + ")", ...slice);
        for (var b = 0; b < (s2 || []).length; b++) pushTarget(s2[b] && s2[b].phone);
      } catch (e2) {
      }
      try {
        var s3 = await db.$queryRawUnsafe("SELECT p.phone FROM Parent p INNER JOIN ParentStudent ps ON ps.parentId = p.id WHERE ps.studentId IN (" + ph2 + ")", ...slice);
        for (var c = 0; c < (s3 || []).length; c++) pushTarget(s3[c] && s3[c].phone);
      } catch (e3) {
      }
    }
    if (!targets.length) return;
    var kindLabel = opts.kind === "homework" ? "واجب جديد 📚" : opts.kind === "exam" ? "امتحان جديد 📝" : opts.kind === "book" ? "كتاب جديد 📖" : opts.kind === "video" ? "فيديو جديد 🎬" : "إعلان جديد 📣";
    var gradeLabel = String(opts.grade || "");
    var message = "في " + kindLabel.replace(/ 📚| 📝| 📖| 🎬| 📣/g, "") + ": " + String(opts.title || "").slice(0, 110) + (gradeLabel ? " — الصف: " + gradeLabel : "");
    var icon = "/push-icon.png";
    try {
      icon = await resolveParentPushIcon();
    } catch (eI) {
    }
    await dispatchParentNotice(targets, gradeLabel || "المنصة", message, {
      title: kindLabel,
      body: String(opts.body || "تابع مع ابني/بنتي من شاشة ولي الأمر").slice(0, 160),
      url: opts.siteUrl || "/#parent-login",
      tag: "parent-content-" + opts.kind,
      icon
    });
  } catch (e) {
    console.error("[parent-notify] new-content notify failed (ignored):", e);
  }
}

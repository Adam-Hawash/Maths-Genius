import { NextResponse } from "next/server";
import { db } from "@/lib/db";
export const runtime = "nodejs";
var STUDENT_TABLES = [
  "payment",
  "examResult",
  "studentActivity",
  "videoProgress",
  "videoAccess",
  "playTicket",
  "complaint",
  "notification",
  "homeworkResult",
  "assistantUse",
  "battlePlayer",
  "challengeEntry",
  "flashcardScore",
  "parentNotification",
  "parentStudent",
  "deviceMessage"
];
var strikeLog = {};
var auditTableChecked = false;
async function ensureAuditLog() {
  if (auditTableChecked) return;
  auditTableChecked = true;
  try {
    await db.$executeRawUnsafe(
      "CREATE TABLE IF NOT EXISTS AuditLog (id TEXT PRIMARY KEY, actor TEXT DEFAULT '', actorId TEXT DEFAULT '', action TEXT DEFAULT '', target TEXT DEFAULT '', ip TEXT DEFAULT '', details TEXT DEFAULT '', createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    );
  } catch (e) {
  }
}
function clientIp(request) {
  try {
    var xf = request.headers.get("x-forwarded-for") || "";
    if (xf) return String(xf.split(",")[0] || "").trim() || "local";
  } catch (e) {
  }
  return "local";
}
function rateLimited(ip) {
  var now = Date.now();
  var arr = (strikeLog[ip] || []).filter(function(t) {
    return now - t < 6e4;
  });
  if (arr.length >= 6) {
    strikeLog[ip] = arr;
    return true;
  }
  arr.push(now);
  strikeLog[ip] = arr;
  return false;
}
export async function POST(request) {
  try {
    await ensureAuditLog();
    var ip = clientIp(request);
    if (rateLimited(ip)) {
      return NextResponse.json({ ok: false, error: "طلبات كثيرة" }, { status: 429 });
    }
    var body = {};
    try {
      body = await request.json();
    } catch (e) {
      body = {};
    }
    var studentId = String(body.studentId || "");
    var offense = Number(body.offense || 0);
    if (!studentId || studentId.indexOf("temp-") === 0) {
      return NextResponse.json({ ok: true, deleted: false });
    }
    var student = null;
    try {
      student = await db.student.findUnique({ where: { id: studentId } });
    } catch (e) {
      student = null;
    }
    if (!student) return NextResponse.json({ ok: true, deleted: false });
    var sent = [];
    try {
      if (body.deviceId) sent.push(String(body.deviceId));
      if (Array.isArray(body.candidates)) {
        for (var i = 0; i < body.candidates.length; i++) {
          if (body.candidates[i]) sent.push(String(body.candidates[i]));
        }
      }
    } catch (e) {
    }
    var owned = [student.deviceId, student.deviceFp, student.creationDeviceId, student.creationDeviceFp].filter(Boolean).map(function(x) {
      return String(x);
    });
    var deviceMatch = false;
    for (var s2 = 0; s2 < sent.length; s2++) {
      if (sent[s2] && owned.indexOf(sent[s2]) !== -1) {
        deviceMatch = true;
        break;
      }
    }
    try {
      await db.$executeRawUnsafe(
        "INSERT INTO AuditLog (id, actor, actorId, action, target, ip, details, createdAt) VALUES (?, 'guard', ?, ?, '', ?, ?, CURRENT_TIMESTAMP)",
        require("node:crypto").randomBytes(16).toString("hex"),
        String(studentId).slice(0, 64),
        offense === 2 ? "devtools_second_strike" : "devtools_first_strike",
        ip.slice(0, 60),
        ("name=" + String(student.name || "").slice(0, 60)).slice(0, 500)
      );
    } catch (eA) {
    }
    if (offense !== 2) {
      return NextResponse.json({ ok: true, deleted: false, warned: true });
    }
    if (!deviceMatch) {
      try {
        await db.$executeRawUnsafe(
          "UPDATE Student SET mustResetPassword = 1, updatedAt = CURRENT_TIMESTAMP WHERE id = ?",
          studentId
        );
      } catch (e) {
      }
      return NextResponse.json({ ok: true, deleted: false, reason: "device-mismatch" });
    }
    var dbAny = db;
    for (var t = 0; t < STUDENT_TABLES.length; t++) {
      try {
        if (dbAny[STUDENT_TABLES[t]] && dbAny[STUDENT_TABLES[t]].deleteMany) {
          await dbAny[STUDENT_TABLES[t]].deleteMany({ where: { studentId } });
        }
      } catch (e) {
      }
    }
    try {
      var parents = await dbAny.parent.findMany({ where: { studentId } });
      for (var p = 0; p < parents.length; p++) {
        var otherKids = 0;
        try {
          otherKids = await dbAny.parentStudent.count({ where: { parentId: parents[p].id } });
        } catch (e) {
          otherKids = 0;
        }
        try {
          if (!otherKids) await dbAny.parent.delete({ where: { id: parents[p].id } });
        } catch (e) {
        }
      }
    } catch (e) {
    }
    try {
      await db.student.delete({ where: { id: studentId } });
    } catch (e) {
    }
    try {
      await db.$executeRawUnsafe(
        "INSERT INTO AuditLog (id, actor, actorId, action, target, ip, details, createdAt) VALUES (?, 'guard', ?, 'devtools_account_deleted', '', ?, ?, CURRENT_TIMESTAMP)",
        require("node:crypto").randomBytes(16).toString("hex"),
        String(studentId).slice(0, 64),
        ip.slice(0, 60),
        "deleted after second devtools strike, device matched".slice(0, 500)
      );
    } catch (eA2) {
    }
    return NextResponse.json({ ok: true, deleted: true });
  } catch (error) {
    console.error("devtools-strike error:", error);
    return NextResponse.json({ ok: false, error: error.message || "Server error" }, { status: 200 });
  }
}

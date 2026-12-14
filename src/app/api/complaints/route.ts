// @ts-nocheck
import { NextResponse } from "next/server";
import { storeGrade } from "@/lib/grade-names";
import { db, safeWrite } from "@/lib/db";
import { ensureDeviceMessageTables } from "@/lib/device-messages";
import { verifyAdminRequest } from "@/lib/admin-session";
import { verifyStudentRequest } from "@/lib/student-session";
export var maxDuration = 10;
var tableEnsured = false;
async function ensureComplaintTable() {
  if (tableEnsured) return;
  try {
    await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS Complaint (
      id TEXT PRIMARY KEY,
      studentId TEXT DEFAULT '',
      studentName TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      grade TEXT DEFAULT '',
      message TEXT NOT NULL,
      summary TEXT DEFAULT '',
      source TEXT NOT NULL DEFAULT 'student',
      status TEXT NOT NULL DEFAULT 'new',
      reply TEXT DEFAULT '',
      reviewedAt DATETIME,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    tableEnsured = true;
  } catch (e) {
    console.error("[Complaints] ensure table failed:", String(e && e.message || e));
  }
}
function cleanText(v, max) {
  return String(v == null ? "" : v).trim().slice(0, max);
}
export async function POST(request) {
  try {
    await ensureComplaintTable();
    var body = {};
    try {
      body = await request.json();
    } catch (e) {
    }
    var message = cleanText(body.message, 4e3);
    if (message.length < 3) {
      return NextResponse.json({ error: "اكتب المشكلة الأول (3 حروف على الأقل)" }, { status: 400 });
    }
    var studentId = cleanText(body.studentId, 64);
    var source = body.source === "ai" ? "ai" : body.source === "public" ? "public" : "student";
    var summary = cleanText(body.summary, 300);
    var studentName = cleanText(body.studentName, 120);
    var phone = cleanText(body.phone, 20);
    var grade = cleanText(body.grade, 30);
    var deviceId = cleanText(body.deviceId, 80);
    try {
      await ensureDeviceMessageTables();
    } catch (e) {
    }
    if (studentId) {
      try {
        var rows = await db.$queryRawUnsafe(
          "SELECT id, name, phone, grade FROM Student WHERE id = ? LIMIT 1",
          studentId
        );
        if (rows && rows.length > 0) {
          studentName = String(rows[0].name || studentName);
          phone = String(rows[0].phone || phone);
          grade = String(rows[0].grade || grade);
        }
      } catch (e) {
      }
    }
    if (!studentId && (!studentName || !phone)) {
      return NextResponse.json({ error: "اكتب اسمك ورقم تليفونك عشان نقدر نتواصل معاك" }, { status: 400 });
    }
    if (!studentName && !phone) {
      return NextResponse.json({ error: "لازم تكون مسجل دخول عشان تبعت شكوى" }, { status: 401 });
    }
    if (studentId) {
      try {
        var cnt = await db.$queryRawUnsafe(
          "SELECT COUNT(*) as c FROM Complaint WHERE studentId = ? AND createdAt >= datetime('now', '-1 day')",
          studentId
        );
        if (cnt && cnt[0] && Number(cnt[0].c) >= 8) {
          return NextResponse.json({ error: "بعت رسايل كتير النهاردة — جرب تاني بكرة بإذن الله 🙏" }, { status: 429 });
        }
      } catch (e) {
      }
    }
    if (!studentId && phone) {
      try {
        var pcnt = await db.$queryRawUnsafe(
          "SELECT COUNT(*) as c FROM Complaint WHERE phone = ? AND createdAt >= datetime('now', '-1 day')",
          phone
        );
        if (pcnt && pcnt[0] && Number(pcnt[0].c) >= 5) {
          return NextResponse.json({ error: "بعت رسايل كتير النهاردة من الرقم ده — جرب تاني بكرة بإذن الله 🙏" }, { status: 429 });
        }
      } catch (e) {
      }
    }
    var id = "cmp_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    await safeWrite(function() {
      return db.$executeRawUnsafe(
        `INSERT INTO Complaint (id, studentId, studentName, phone, grade, message, summary, source, status, reply, deviceId, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', '', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        id,
        studentId,
        studentName,
        phone,
        /* (S-4a — توحيد الصفوف) الكتابة بالاسم المعتمد */
        storeGrade(grade),
        message,
        summary,
        source,
        deviceId
      );
    });
    var created = await db.$queryRawUnsafe("SELECT * FROM Complaint WHERE id = ? LIMIT 1", id) || [];
    return NextResponse.json({ message: "تم إرسال رسالتك ✅", complaint: created[0] || null }, { status: 201 });
  } catch (error) {
    console.error("[Complaints] POST error:", error);
    return NextResponse.json({ error: "حصلت مشكلة في السيرفر — جرب تاني" }, { status: 500 });
  }
}
export async function GET(request) {
  try {
    await ensureComplaintTable();
    var url = new URL(request.url);
    /* التحصين v3: شكاوي الطالب = شكاويه هو بس — الهوية من الجلسة الموقعة */
    var sessStudent = "";
    try {
      sessStudent = await verifyStudentRequest();
    } catch (eSess) {
      sessStudent = "";
    }
    var urlStudentId = cleanText(url.searchParams.get("studentId"), 64);
    if (sessStudent && urlStudentId && String(urlStudentId) !== String(sessStudent)) {
      return NextResponse.json({ error: "غير مصرح" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    if (!sessStudent && urlStudentId) {
      return NextResponse.json({ error: "سجل الدخول الأول" }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    var studentId = sessStudent || urlStudentId;
    var status = cleanText(url.searchParams.get("status"), 20);
    if (!studentId) {
      var admGate = await verifyAdminRequest();
      if (!admGate) {
        return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
      }
    }
    var rows = [];
    if (studentId) {
      rows = await db.$queryRawUnsafe(
        "SELECT * FROM Complaint WHERE studentId = ? ORDER BY createdAt DESC LIMIT 50",
        studentId
      ) || [];
    } else {
      if (status === "new" || status === "resolved") {
        rows = await db.$queryRawUnsafe(
          "SELECT * FROM Complaint WHERE status = ? ORDER BY createdAt DESC LIMIT 300",
          status
        ) || [];
      } else {
        rows = await db.$queryRawUnsafe("SELECT * FROM Complaint ORDER BY createdAt DESC LIMIT 300") || [];
      }
    }
    if (!studentId) {
      try {
        var needIds = [];
        rows.forEach(function(r) {
          if (r.studentId && (!r.studentName || !r.phone) && needIds.indexOf(r.studentId) === -1) needIds.push(r.studentId);
        });
        if (needIds.length > 0) {
          var ph = needIds.map(function() {
            return "?";
          }).join(",");
          var srows = await db.$queryRawUnsafe(
            "SELECT id, name, phone, grade FROM Student WHERE id IN (" + ph + ")",
            ...needIds
          ) || [];
          var smap = {};
          srows.forEach(function(s) {
            smap[s.id] = s;
          });
          rows.forEach(function(r) {
            var s = smap[r.studentId];
            if (s) {
              if (!r.studentName) r.studentName = String(s.name || "");
              if (!r.phone) r.phone = String(s.phone || "");
              if (!r.grade) r.grade = String(s.grade || "");
            }
          });
        }
      } catch (e) {
      }
    }
    if (!studentId) {
      try {
        var phones = [];
        rows.forEach(function(r) {
          var p = String(r.phone || "").trim();
          if (p && phones.indexOf(p) === -1) phones.push(p);
        });
        if (phones.length > 0) {
          var pph = phones.map(function() {
            return "?";
          }).join(",");
          var mrows = await db.$queryRawUnsafe(
            "SELECT id, name, grade, phone FROM Student WHERE phone IN (" + pph + ") LIMIT 100",
            ...phones
          ) || [];
          var pmap = {};
          mrows.forEach(function(s) {
            pmap[String(s.phone || "").trim()] = s;
          });
          rows.forEach(function(r) {
            var m = pmap[String(r.phone || "").trim()];
            if (m) r.matchedStudent = { id: m.id, name: String(m.name || ""), grade: String(m.grade || "") };
          });
        }
      } catch (e) {
      }
    }
    var newCount = rows.filter(function(r) {
      return r.status === "new";
    }).length;
    return NextResponse.json({ complaints: rows, newCount });
  } catch (error) {
    console.error("[Complaints] GET error:", error);
    return NextResponse.json({ complaints: [], newCount: 0, error: "حصلت مشكلة في السيرفر" }, { status: 500 });
  }
}

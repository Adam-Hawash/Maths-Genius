import { NextResponse } from "next/server";
import { verifyParentRequest, verifyAdminRequest } from "@/lib/student-session";
import { db } from "@/lib/db";
import { resolveParentStudent } from "@/lib/parent-students";
var parentDdlDone = null;
function ensureParentTable() {
  if (!parentDdlDone) {
    parentDdlDone = async function() {
      try {
        await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS Parent (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL UNIQUE, password TEXT NOT NULL DEFAULT '', studentId TEXT NOT NULL, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
        try {
          await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_parent_student ON Parent(studentId)");
        } catch (e) {
        }
      } catch (e) {
        parentDdlDone = null;
      }
    }();
  }
  return parentDdlDone;
}
export async function GET(request) {
  try {
    var searchParams = new URL(request.url).searchParams;
    /* التحصين v3 (برومبت الأمن الحرفي البند 1): parentId في الـ URL كان
       Bearer token لا ينتهي — الهوية دلوقتي من الجلسة الموقعة (كوكي
       HttpOnly). query parentId بيتقبل بس لو مطابق للجلسة أو من أدمن. */
    var sessParentR = "";
    try {
      sessParentR = await verifyParentRequest();
    } catch (eSpR) {
      sessParentR = "";
    }
    var admParentR = "";
    try {
      admParentR = await verifyAdminRequest();
    } catch (eApR) {
      admParentR = "";
    }
    var urlParentR = searchParams.get("parentId") || "";
    var parentId = sessParentR || urlParentR;
    var studentIdParam = searchParams.get("studentId") || "";
    if (sessParentR && urlParentR && String(urlParentR) !== String(sessParentR)) {
      return NextResponse.json({ error: "غير مصرح" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    if (!sessParentR && !admParentR && urlParentR) {
      return NextResponse.json({ error: "جلسة ولي الأمر منتهية — سجل دخول تاني" }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    if (!parentId) {
      return NextResponse.json({ error: "طلب ناقص" }, { status: 400 });
    }
    var parent = null;
    try {
      await ensureParentTable();
    } catch (eDdl) {
    }
    try {
      parent = await db.parent.findUnique({ where: { id: parentId } });
    } catch (pErr) {
    }
    if (!parent) {
      return NextResponse.json({ error: "جلسة ولي الأمر منتهية — سجل دخول تاني" }, { status: 401 });
    }
    var resolved = await resolveParentStudent(parent, studentIdParam);
    var students = resolved.students;
    var student = resolved.selected;
    var studentsOut = students.map(function(s) {
      return { id: s.id, name: s.name, grade: s.grade, status: s.status, isPaidAccess: !!s.isPaidAccess };
    });
    if (!student) {
      return NextResponse.json({
        parent: { id: parent.id, name: parent.name, phone: parent.phone },
        students: studentsOut,
        student: null,
        homeworks: [],
        exams: [],
        videos: null
      });
    }
    var videos = null;
    try {
      var vp = await db.videoProgress.findMany({ where: { studentId: student.id } });
      var sumW = 0, sumT = 0, done = 0;
      for (var vi = 0; vi < vp.length; vi++) {
        var row = vp[vi];
        var t = Math.max(Number(row.totalSeconds) || 0, 0);
        var w = Math.max(Number(row.watchedSeconds) || 0, 0);
        if (t > 0 && w > t) w = t;
        if (row.completed === true) {
          done++;
          if (t > 0) w = t;
        }
        sumW += w;
        sumT += t;
      }
      videos = { count: vp.length, completed: done, percent: sumT > 0 ? Math.round(sumW / sumT * 100) : done > 0 ? 100 : 0 };
    } catch (vErr) {
      videos = null;
    }
    var hwResults = [];
    var examResults = [];
    try {
      hwResults = await db.homeworkResult.findMany({
        where: { studentId: student.id },
        orderBy: { submittedAt: "desc" },
        take: 100
      });
    } catch (hErr) {
      hwResults = [];
    }
    try {
      examResults = await db.examResult.findMany({
        where: { studentId: student.id },
        orderBy: { submittedAt: "desc" },
        take: 100
      });
    } catch (eErr) {
      examResults = [];
    }
    var hwIds = hwResults.map(function(r) {
      return r.homeworkId;
    });
    var examIds = examResults.map(function(r) {
      return r.examId;
    });
    var hwTitles = {};
    var examTitles = {};
    try {
      if (hwIds.length > 0) {
        var hws = await db.homework.findMany({ where: { id: { in: hwIds } } });
        hws.forEach(function(h) {
          hwTitles[h.id] = h.title || "واجب";
        });
      }
    } catch (t1) {
    }
    try {
      if (examIds.length > 0) {
        var exs = await db.exam.findMany({ where: { id: { in: examIds } } });
        exs.forEach(function(e) {
          examTitles[e.id] = e.title || "امتحان";
        });
      }
    } catch (t2) {
    }
    var homeworks = hwResults.map(function(r) {
      return {
        id: r.id,
        homeworkId: r.homeworkId,
        title: hwTitles[r.homeworkId] || "واجب",
        score: r.score,
        maxScore: r.maxScore,
        submittedAt: r.submittedAt
      };
    });
    var exams = examResults.map(function(r) {
      return {
        id: r.id,
        examId: r.examId,
        title: examTitles[r.examId] || "امتحان",
        score: r.score,
        maxScore: r.maxScore,
        submittedAt: r.submittedAt
      };
    });
    return NextResponse.json({
      parent: { id: parent.id, name: parent.name, phone: parent.phone },
      /* (2026-و79) قايمة كل الأبناء — البورتال بيعرض مبدّل بينهم */
      students: studentsOut,
      student: {
        id: student.id,
        name: student.name,
        grade: student.grade,
        status: student.status,
        isPaidAccess: !!student.isPaidAccess
      },
      homeworks,
      exams,
      videos
    });
  } catch (err) {
    console.error("Parent results error:", err);
    return NextResponse.json({ error: "حدث خطأ مؤقت في السيرفر — جرب تاني بعد لحظات" }, { status: 500 });
  }
}

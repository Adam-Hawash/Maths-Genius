import { NextResponse, after } from "next/server";
import { scrubExamLikeForStudent } from "@/lib/answer-key-scrub";
import { db, safeWrite } from "@/lib/db";
import { notifyStudents } from "@/lib/notify";
import { notifyParentsOfNewContent } from "@/lib/parent-notify";
import { notifyParentsOfAssignment } from "@/lib/parent-notify";
import { isAdmin } from "@/lib/video-guard-server";
import { questionsJsonForStudent } from "@/lib/table-sanitize";
var _hwColsReady = null;
async function ensureHomeworkFeatureColumns() {
  if (!_hwColsReady) {
    _hwColsReady = async function() {
      try {
        await db.$executeRawUnsafe("ALTER TABLE Homework ADD COLUMN scheduledAt DATETIME");
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Homework ADD COLUMN targetStudentIds TEXT DEFAULT ''");
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Homework ADD COLUMN targetGroupIds TEXT DEFAULT ''");
      } catch (e) {
      }
    }();
  }
  await _hwColsReady;
}
function parseTargetIds(raw) {
  try {
    var p = JSON.parse(String(raw || "[]"));
    return Array.isArray(p) ? p : [];
  } catch (e) {
    return [];
  }
}
import { gradeVariants, storeGrade } from "@/lib/grade-names";
export async function GET(request) {
  try {
    await ensureHomeworkFeatureColumns();
    const { searchParams } = new URL(request.url);
    const grade = searchParams.get("grade");
    const keyword = searchParams.get("keyword");
    const page = parseInt(searchParams.get("page") || "1");
    const pageSize = parseInt(searchParams.get("pageSize") || "20");
    const adminId = searchParams.get("adminId");
    const admin = await isAdmin(adminId);
    const studentId = searchParams.get("studentId") || "";
    const where = {};
    if (grade) {
      where.OR = [
        { grade: { in: gradeVariants(grade) } }
      ];
    }
    if (keyword) {
      where.OR = where.OR ? [...where.OR, { title: { contains: keyword } }] : [{ title: { contains: keyword } }];
    }
    if (!admin) {
      where.AND = [{ OR: [{ scheduledAt: null }, { scheduledAt: { lte: /* @__PURE__ */ new Date() } }] }];
    }
    const [homework, total] = await Promise.all([
      db.homework.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize
      }),
      db.homework.count({ where })
    ]);
    let visibleHw = homework;
    if (!admin) {
      var studentGroupHw = "";
      if (studentId) {
        try {
          var sgRowsHw = await db.$queryRawUnsafe("SELECT groupId FROM Student WHERE id = ? LIMIT 1", studentId);
          if (sgRowsHw && sgRowsHw.length > 0) studentGroupHw = String(sgRowsHw[0].groupId || "");
        } catch (sgErr) {
        }
      }
      visibleHw = visibleHw.filter(function(h) {
        var t = parseTargetIds(h && h.targetStudentIds);
        var g = parseTargetIds(h && h.targetGroupIds);
        if (t.length === 0 && g.length === 0) return true;
        var byStudent = !!studentId && t.indexOf(studentId) !== -1;
        var byGroup = !!studentGroupHw && g.indexOf(studentGroupHw) !== -1;
        return byStudent || byGroup;
      });
    }
    const outHomework = admin ? visibleHw.map(function(h) {
      var isScheduled = h && h.scheduledAt ? new Date(h.scheduledAt).getTime() > Date.now() : false;
      return { ...h, scheduled: isScheduled };
    }) : (
      /* (2026-و55) للطالب: الجداول اللي الـ AI مجاوبها كله بتتفضى —
         الطالب هو اللي يكتب فيها، والقيم الأصلية بتفضل في الداتابيز للإدمن */
      visibleHw.map(function(h) {
        if (!h || typeof h.questions !== "string" || h.questions.indexOf("table") === -1) return scrubExamLikeForStudent(h);
        try {
          return scrubExamLikeForStudent(Object.assign({}, h, { questions: questionsJsonForStudent(h.questions) }));
        } catch (e) {
          return scrubExamLikeForStudent(h);
        }
      })
    );
    return NextResponse.json({ homework: outHomework, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
  } catch (error) {
    console.error("Homework fetch error:", error);
    return NextResponse.json({ error: "Server error: " + (error.message || String(error)) }, { status: 500 });
  }
}
export async function POST(request) {
  try {
    await ensureHomeworkFeatureColumns();
    const body = await request.json();
    const { title, content, grade, filePath, fileType, answerKeyPath, answerKeyType, thumbnail, questions, scheduledAt, targetStudentIds, targetGroupIds } = body;
    var hwAdmin = await isAdmin(body.adminId);
    if (!hwAdmin) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    if (!title || !grade) {
      return NextResponse.json({ error: "Title and grade are required" }, { status: 400 });
    }
    var scheduledDate = null;
    if (scheduledAt) {
      try {
        var d = new Date(String(scheduledAt));
        if (!isNaN(d.getTime())) scheduledDate = d;
      } catch (e) {
      }
    }
    var targetIds = "[]";
    if (targetStudentIds !== void 0 && targetStudentIds !== null) {
      var tArr = [];
      if (Array.isArray(targetStudentIds)) tArr = targetStudentIds;
      else {
        try {
          var tp = JSON.parse(String(targetStudentIds));
          if (Array.isArray(tp)) tArr = tp;
        } catch (e) {
        }
      }
      var tClean = tArr.map(function(x) {
        return String(x == null ? "" : x).trim();
      }).filter(Boolean);
      tClean = tClean.filter(function(x, i) {
        return tClean.indexOf(x) === i;
      });
      targetIds = JSON.stringify(tClean);
    }
    var targetGids = "[]";
    if (targetGroupIds !== void 0 && targetGroupIds !== null) {
      var gArr = [];
      if (Array.isArray(targetGroupIds)) gArr = targetGroupIds;
      else {
        try {
          var gp2 = JSON.parse(String(targetGroupIds));
          if (Array.isArray(gp2)) gArr = gp2;
        } catch (e) {
        }
      }
      var gClean = gArr.map(function(x) {
        return String(x == null ? "" : x).trim();
      }).filter(Boolean);
      gClean = gClean.filter(function(x, i) {
        return gClean.indexOf(x) === i;
      });
      targetGids = JSON.stringify(gClean);
    }
    const homework = await safeWrite(function() {
      return db.homework.create({
        data: {
          title,
          content: content || "",
          /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد الكامل */
          grade: storeGrade(grade),
          filePath: filePath || "",
          fileType: fileType || "",
          thumbnail: thumbnail || "",
          answerKeyPath: answerKeyPath || "",
          answerKeyType: answerKeyType || "",
          questions: questions || "",
          scheduledAt: scheduledDate,
          targetStudentIds: targetIds,
          targetGroupIds: targetGids
        }
      });
    });
    var scheduledFuture = !!(scheduledDate && scheduledDate.getTime() > Date.now() + 6e4);
    var assignIds = [];
    try {
      var nIds = [];
      try {
        var tp = JSON.parse(targetIds);
        if (Array.isArray(tp)) nIds = tp.filter(Boolean);
      } catch (e) {
      }
      assignIds = nIds.slice();
      if (!scheduledFuture) {
        try {
          await notifyStudents({ studentIds: nIds, grade: storeGrade(String(grade || "")), type: "homework", title: "📚 واجب جديد: " + String(title), body: "دخل من تاب الواجبات وسلّمه قبل ميعاده" });
        } catch (nE) {
        }
        try {
          await notifyParentsOfNewContent({ studentIds: nIds, grade: String(grade || ""), kind: "homework", title: String(title), body: "اتبعت واجب جديد — تابع مع ابني/بنتي من شاشة ولي الأمر" });
        } catch (npE) {
        }
      }
    } catch (nE) {
    }
    var hwGrade = String(grade || "");
    var hwTitle = String(title || "");
    if (!scheduledFuture) after(async function() {
      try {
        var ids = assignIds.slice();
        if (!ids.length && hwGrade) {
          try {
            var gRows = await db.$queryRawUnsafe("SELECT id FROM Student WHERE status IN ('approved','paid') AND grade = ?", hwGrade);
            ids = (gRows || []).map(function(r) {
              return String(r.id);
            });
          } catch (eG) {
          }
        }
        for (var pi = 0; pi < ids.length; pi++) {
          await notifyParentsOfAssignment({ studentId: ids[pi], kind: "homework", title: hwTitle });
        }
      } catch (eA) {
        console.error("[homework] parent assignment notify failed (ignored):", eA);
      }
    });
    return NextResponse.json({ message: "Homework added", homework }, { status: 201 });
  } catch (error) {
    console.error("Homework create error:", error);
    return NextResponse.json({ error: "Server error: " + (error.message || String(error)) }, { status: 500 });
  }
}

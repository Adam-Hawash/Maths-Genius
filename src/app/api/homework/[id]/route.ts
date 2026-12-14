import { NextResponse } from "next/server";
import { scrubExamLikeForStudent } from "@/lib/answer-key-scrub";
import { verifyAdminRequest } from "@/lib/admin-session";
import { db, safeWrite } from "@/lib/db";
import { isAdmin } from "@/lib/video-guard-server";
import { storeGrade } from "@/lib/grade-names";
import { collectMediaIds, deleteMediaByIds, examHomeworkMediaTexts } from "@/lib/media-cleanup";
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
export async function GET(_request, { params }) {
  try {
    const { id } = await params;
    const homework = await db.homework.findUnique({ where: { id } });
    if (!homework) {
      return NextResponse.json({ error: "الواجب غير موجود" }, { status: 404 });
    }
    /* التحصين v3: مفتاح الإجابات للأدمن بس (التحقق بالجلسة الموقعة) */
    var admSingleHw = "";
    try {
      admSingleHw = await verifyAdminRequest();
    } catch (eAdm2) {
      admSingleHw = "";
    }
    if (!admSingleHw) {
      return NextResponse.json({ homework: scrubExamLikeForStudent(homework) }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ homework });
  } catch (error) {
    console.error("فشل جلب الواجب:", error);
    return NextResponse.json({ error: "حدث خطأ في السيرفر" }, { status: 500 });
  }
}
export async function PATCH(request, { params }) {
  try {
    const { id } = await params;
    const body = await request.json();
    if (!await isAdmin(body && body.adminId)) {
      return NextResponse.json({ error: "غير مسموح" }, { status: 401 });
    }
    await ensureHomeworkFeatureColumns();
    const existing = await db.homework.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "الواجب غير موجود" }, { status: 404 });
    }
    if (body.scheduledAt === void 0 && body.targetStudentIds === void 0 && body.targetGroupIds === void 0 && body.grade === void 0 && body.title === void 0) {
      return NextResponse.json({ error: "لا توجد حقول للتعديل" }, { status: 400 });
    }
    var data = {};
    if (body.grade !== void 0) {
      var grN = String(body.grade == null ? "" : body.grade).trim();
      if (!grN) return NextResponse.json({ error: "الصف مطلوب — اختار الصف الجديد" }, { status: 400 });
      if (grN.length > 120) grN = grN.slice(0, 120);
      data.grade = grN;
    }
    if (body.title !== void 0) {
      var tiN = String(body.title == null ? "" : body.title).trim();
      if (!tiN) return NextResponse.json({ error: "الاسم مطلوب — اكتب الاسم الجديد" }, { status: 400 });
      if (tiN.length > 200) tiN = tiN.slice(0, 200);
      data.title = tiN;
    }
    if (body.targetStudentIds !== void 0) {
      var tArr = [];
      if (Array.isArray(body.targetStudentIds)) tArr = body.targetStudentIds;
      else {
        try {
          var tp = JSON.parse(String(body.targetStudentIds));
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
      data.targetStudentIds = JSON.stringify(tClean);
    }
    if (body.targetGroupIds !== void 0) {
      var gArr = [];
      if (Array.isArray(body.targetGroupIds)) gArr = body.targetGroupIds;
      else {
        try {
          var gp = JSON.parse(String(body.targetGroupIds));
          if (Array.isArray(gp)) gArr = gp;
        } catch (e) {
        }
      }
      var gClean = gArr.map(function(x) {
        return String(x == null ? "" : x).trim();
      }).filter(Boolean);
      gClean = gClean.filter(function(x, i) {
        return gClean.indexOf(x) === i;
      });
      data.targetGroupIds = JSON.stringify(gClean);
    }
    if (body.scheduledAt !== void 0) {
      if (body.scheduledAt === null || body.scheduledAt === "") {
        data.scheduledAt = null;
      } else {
        try {
          var sd = new Date(String(body.scheduledAt));
          if (isNaN(sd.getTime())) throw new Error("bad date");
          data.scheduledAt = sd;
        } catch (e) {
          return NextResponse.json({ error: "صيغة الموعد غير صحيحة" }, { status: 400 });
        }
      }
    }
    const homework = await safeWrite(function() {
      return db.homework.update({ where: { id }, data });
    });
    return NextResponse.json({ message: "تم تحديث إعدادات الواجب", homework });
  } catch (error) {
    console.error("PATCH homework error:", error);
    return NextResponse.json({ error: "حدث خطأ في السيرفر" }, { status: 500 });
  }
}
export async function PUT(request, { params }) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { title, content, grade, questions } = body;
    if (!await isAdmin(body && body.adminId)) {
      return NextResponse.json({ error: "غير مسموح" }, { status: 401 });
    }
    const existing = await db.homework.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "الواجب غير موجود" }, { status: 404 });
    }
    const homework = await db.homework.update({
      where: { id },
      data: {
        ...title && { title },
        ...content && { content },
        /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد الكامل */
        ...grade && { grade: storeGrade(grade) },
        ...questions !== void 0 && { questions: typeof questions === "string" ? questions : JSON.stringify(questions) }
      }
    });
    return NextResponse.json({ message: "تم تحديث الواجب بنجاح", homework });
  } catch (error) {
    console.error("تحديث الواجبفشل:", error);
    return NextResponse.json({ error: "حدث خطأ في السيرفر" }, { status: 500 });
  }
}
export async function DELETE(request, { params }) {
  try {
    const { id } = await params;
    var adminIdDel = request.nextUrl.searchParams.get("adminId");
    if (!adminIdDel) {
      try {
        var bodyDel = await request.json();
        if (bodyDel && bodyDel.adminId) adminIdDel = String(bodyDel.adminId);
      } catch (e) {
      }
    }
    if (!await isAdmin(adminIdDel)) {
      return NextResponse.json({ error: "غير مسموح — الحذف للأدمن بس" }, { status: 401 });
    }
    const existing = await db.homework.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "الواجب غير موجود" }, { status: 404 });
    }
    var mediaDeleted = 0;
    try {
      var resRows = await db.$queryRawUnsafe(
        "SELECT answers, writingResults FROM HomeworkResult WHERE homeworkId = ?",
        id
      );
      var texts = examHomeworkMediaTexts(existing);
      for (var ri = 0; ri < resRows.length; ri++) {
        texts.push(resRows[ri].answers);
        texts.push(resRows[ri].writingResults);
      }
      mediaDeleted = await deleteMediaByIds(collectMediaIds(texts));
    } catch (e) {
      console.error("تنظيف ملفات الواجب فشل (الحذف مستمر):", e);
    }
    try {
      await safeWrite(async function() {
        await db.$transaction([
          db.$executeRawUnsafe("DELETE FROM HomeworkResult WHERE homeworkId = ?", id),
          db.$executeRawUnsafe("DELETE FROM Homework WHERE id = ?", id)
        ]);
      });
    } catch (txErr) {
      console.error("حذف الواجب المتسلسل فشل — رجوع للحذف المتتابع:", txErr);
      try {
        await db.$executeRawUnsafe("DELETE FROM HomeworkResult WHERE homeworkId = ?", id);
      } catch (e) {
        console.error("حذف تسليمات الواجب فشل:", e);
        try {
          await db.homeworkResult.deleteMany({ where: { homeworkId: id } });
        } catch (e2) {
        }
      }
      await db.homework.delete({ where: { id } });
    }
    return NextResponse.json({ message: "تم حذف الواجب بنجاح", mediaDeleted });
  } catch (error) {
    console.error("حذف الواجبفشل:", error);
    return NextResponse.json({ error: "حدث خطأ في السيرفر" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { scrubExamLikeForStudent } from "@/lib/answer-key-scrub";
import { verifyAdminRequest } from "@/lib/admin-session";
import { db, safeWrite } from "@/lib/db";
import { isAdmin } from "@/lib/video-guard-server";
import { storeGrade } from "@/lib/grade-names";
import { collectMediaIds, deleteMediaByIds, examHomeworkMediaTexts } from "@/lib/media-cleanup";
var _examColsReady = null;
async function ensureExamFeatureColumns() {
  if (!_examColsReady) {
    _examColsReady = async function() {
      try {
        await db.$executeRawUnsafe("ALTER TABLE Exam ADD COLUMN showResult INTEGER DEFAULT 0");
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Exam ADD COLUMN timeLimitMin INTEGER DEFAULT 0");
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Exam ADD COLUMN scheduledAt DATETIME");
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Exam ADD COLUMN targetStudentIds TEXT DEFAULT ''");
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Exam ADD COLUMN targetGroupIds TEXT DEFAULT ''");
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Exam ADD COLUMN endsAt DATETIME");
      } catch (e) {
      }
    }();
  }
  await _examColsReady;
}
export async function GET(_request, { params }) {
  try {
    const { id } = await params;
    const exam = await db.exam.findUnique({ where: { id } });
    if (!exam) {
      return NextResponse.json({ error: "الامتحان غير موجود" }, { status: 404 });
    }
    try {
      var endsMs115 = exam.endsAt ? new Date(exam.endsAt).getTime() : 0;
      if (endsMs115 && Date.now() >= endsMs115) {
        var adminOk115 = false;
        try {
          var adminId115 = new URL(_request.url).searchParams.get("adminId") || "";
          if (adminId115) adminOk115 = await isAdmin(adminId115);
        } catch (e) {
        }
        if (!adminOk115) {
          return NextResponse.json({ error: "مدة الامتحان خلصت", ended: true }, { status: 410 });
        }
      }
    } catch (e115) {
    }
    /* التحصين v3: مفتاح الإجابات للأدمن بس (التحقق بالجلسة الموقعة) */
    var admSingle = "";
    try {
      admSingle = await verifyAdminRequest();
    } catch (eAdm1) {
      admSingle = "";
    }
    if (!admSingle) {
      return NextResponse.json({ exam: scrubExamLikeForStudent(exam) }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ exam });
  } catch (error) {
    console.error("فشل جلب الامتحان:", error);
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
    await ensureExamFeatureColumns();
    const existing = await db.exam.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "الامتحان غير موجود" }, { status: 404 });
    }
    const data = {};
    if (body.title !== void 0) {
      var tiN = String(body.title == null ? "" : body.title).trim();
      if (!tiN) return NextResponse.json({ error: "الاسم مطلوب — اكتب الاسم الجديد" }, { status: 400 });
      if (tiN.length > 200) tiN = tiN.slice(0, 200);
      data.title = tiN;
    }
    if (body.showResult !== void 0) {
      data.showResult = body.showResult === true || body.showResult === "true" || body.showResult === 1;
    }
    if (body.timeLimitMin !== void 0) {
      var tl = parseInt(String(body.timeLimitMin === null || body.timeLimitMin === "" ? "0" : body.timeLimitMin), 10);
      if (isNaN(tl) || tl < 0) tl = 0;
      data.timeLimitMin = tl;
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
    if (body.endsAt !== void 0) {
      if (body.endsAt === null || body.endsAt === "") {
        data.endsAt = null;
      } else {
        try {
          var ed115 = new Date(String(body.endsAt));
          if (isNaN(ed115.getTime())) throw new Error("bad date");
          data.endsAt = ed115;
        } catch (e) {
          return NextResponse.json({ error: "صيغة وقت النهاية غير صحيحة" }, { status: 400 });
        }
      }
    }
    if (body.targetStudentIds !== void 0) {
      var arr = [];
      if (Array.isArray(body.targetStudentIds)) arr = body.targetStudentIds;
      else {
        try {
          var pp = JSON.parse(String(body.targetStudentIds));
          if (Array.isArray(pp)) arr = pp;
        } catch (e) {
        }
      }
      var cleanIds = arr.map(function(x) {
        return String(x == null ? "" : x).trim();
      }).filter(Boolean);
      cleanIds = cleanIds.filter(function(x, i) {
        return cleanIds.indexOf(x) === i;
      });
      data.targetStudentIds = JSON.stringify(cleanIds);
    }
    if (body.targetGroupIds !== void 0) {
      var garr = [];
      if (Array.isArray(body.targetGroupIds)) garr = body.targetGroupIds;
      else {
        try {
          var gp = JSON.parse(String(body.targetGroupIds));
          if (Array.isArray(gp)) garr = gp;
        } catch (e) {
        }
      }
      var cleanGids = garr.map(function(x) {
        return String(x == null ? "" : x).trim();
      }).filter(Boolean);
      cleanGids = cleanGids.filter(function(x, i) {
        return cleanGids.indexOf(x) === i;
      });
      data.targetGroupIds = JSON.stringify(cleanGids);
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "لا توجد حقول للتعديل" }, { status: 400 });
    }
    const exam = await safeWrite(function() {
      return db.exam.update({ where: { id }, data });
    });
    return NextResponse.json({ message: "تم تحديث إعدادات الامتحان", exam });
  } catch (error) {
    console.error("PATCH exam error:", error);
    return NextResponse.json({ error: "حدث خطأ في السيرفر" }, { status: 500 });
  }
}
export async function PUT(request, { params }) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { title, content, grade, questions, models, modelMode, fixedModel } = body;
    if (!await isAdmin(body && body.adminId)) {
      return NextResponse.json({ error: "غير مسموح" }, { status: 401 });
    }
    const existing = await db.exam.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "الامتحان غير موجود" }, { status: 404 });
    }
    const exam = await db.exam.update({
      where: { id },
      data: {
        ...title && { title },
        ...content && { content },
        /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد الكامل */
        ...grade && { grade: storeGrade(grade) },
        ...questions !== void 0 && { questions: typeof questions === "string" ? questions : JSON.stringify(questions) },
        ...models !== void 0 && { models: typeof models === "string" ? models : JSON.stringify(models) },
        ...modelMode !== void 0 && { modelMode: modelMode === "fixed" ? "fixed" : "random" },
        ...fixedModel !== void 0 && { fixedModel: modelMode === "fixed" ? String(fixedModel || "") : "" }
      }
    });
    return NextResponse.json({ message: "تم تحديث الامتحان بنجاح", exam });
  } catch (error) {
    console.error("تحديث الامتحانفشل:", error);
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
    const existing = await db.exam.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "الامتحان غير موجود" }, { status: 404 });
    }
    var mediaDeleted = 0;
    try {
      var resRows = await db.$queryRawUnsafe(
        "SELECT answers, writingResults FROM ExamResult WHERE examId = ?",
        id
      );
      var texts = examHomeworkMediaTexts(existing);
      for (var ri = 0; ri < resRows.length; ri++) {
        texts.push(resRows[ri].answers);
        texts.push(resRows[ri].writingResults);
      }
      mediaDeleted = await deleteMediaByIds(collectMediaIds(texts));
    } catch (e) {
      console.error("تنظيف ملفات الامتحان فشل (الحذف مستمر):", e);
    }
    try {
      await safeWrite(async function() {
        await db.$transaction([
          db.$executeRawUnsafe("DELETE FROM ExamResult WHERE examId = ?", id),
          db.$executeRawUnsafe("DELETE FROM Exam WHERE id = ?", id)
        ]);
      });
    } catch (txErr) {
      console.error("حذف الامتحان المتسلسل فشل — رجوع للحذف المتتابع:", txErr);
      try {
        await db.$executeRawUnsafe("DELETE FROM ExamResult WHERE examId = ?", id);
      } catch (e) {
        console.error("حذف نتايج الامتحان فشل:", e);
        try {
          await db.examResult.deleteMany({ where: { examId: id } });
        } catch (e2) {
        }
      }
      await db.exam.delete({ where: { id } });
    }
    return NextResponse.json({ message: "تم حذف الامتحان بنجاح", mediaDeleted });
  } catch (error) {
    console.error("حذف الامتحانفشل:", error);
    return NextResponse.json({ error: "حدث خطأ في السيرفر" }, { status: 500 });
  }
}

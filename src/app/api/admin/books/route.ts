// @ts-nocheck
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { isAdmin } from "@/lib/video-guard-server";
import { notifyStudents } from "@/lib/notify";
import { storeGrade } from "@/lib/grade-names";
export const runtime = "nodejs";
var _bookTableReady = null;
function ensureBookTable() {
  if (!_bookTableReady) {
    _bookTableReady = async function() {
      try {
        await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS Book (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', filePath TEXT NOT NULL DEFAULT '', fileName TEXT NOT NULL DEFAULT '', sourceUrl TEXT NOT NULL DEFAULT '', fileType TEXT NOT NULL DEFAULT 'application/pdf', sizeBytes INTEGER NOT NULL DEFAULT 0, grade TEXT NOT NULL DEFAULT '', createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL)");
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Book ADD COLUMN sourceUrl TEXT NOT NULL DEFAULT ''");
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Book ADD COLUMN usage TEXT NOT NULL DEFAULT 'both'");
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe("ALTER TABLE Book ADD COLUMN questionsJson TEXT NOT NULL DEFAULT ''");
      } catch (e) {
      }
    }();
  }
  return _bookTableReady;
}
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const adminId = searchParams.get("adminId");
    const admin = await isAdmin(adminId);
    if (!admin) {
      return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
    }
    await ensureBookTable();
    const books = await db.book.findMany({ orderBy: { createdAt: "desc" } });
    return NextResponse.json({ books: books || [] });
  } catch (error) {
    console.error("Books list error:", error);
    return NextResponse.json({ error: "Server error: " + (error.message || String(error)) }, { status: 500 });
  }
}
function normalizeBookSourceUrl(raw) {
  var url = String(raw || "").trim();
  if (!/^https?:\/\//i.test(url)) return null;
  return url;
}
export async function POST(request) {
  try {
    const { searchParams } = new URL(request.url);
    const adminId = searchParams.get("adminId");
    const admin = await isAdmin(adminId);
    if (!admin) {
      return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
    }
    await ensureBookTable();
    const body = await request.json();
    const { title, description, filePath, fileName, fileType, sizeBytes, grade } = body || {};
    var usageRaw = String(body && body.usage || "both");
    var usage = usageRaw === "homework" || usageRaw === "questions" ? usageRaw : "both";
    if (!title || !String(title).trim()) {
      return NextResponse.json({ error: "العنوان مطلوب" }, { status: 400 });
    }
    var sourceUrlRaw = body && body.sourceUrl ? String(body.sourceUrl) : "";
    if (sourceUrlRaw.trim()) {
      var sourceUrl = normalizeBookSourceUrl(sourceUrlRaw);
      if (!sourceUrl) {
        return NextResponse.json({ error: "اللينك غير صالح — لازم يبدأ بـ http:// أو https://" }, { status: 400 });
      }
      const linkBook = await safeWrite(function() {
        return db.book.create({
          data: {
            title: String(title).trim(),
            description: String(description || ""),
            filePath: "",
            fileName: "",
            sourceUrl,
            fileType: "application/pdf",
            sizeBytes: 0,
            /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد */
            grade: storeGrade(String(grade || "")),
            usage
          }
        });
      });
      try {
        await notifyStudents({
          /* (S-4a — توحيد الصفوف) إشعار بالاسم المعتمد */
          grade: storeGrade(String(grade || "")),
          type: "book",
          title: "📕 كتاب جديد اتضاف: " + String(title).trim(),
          body: String(description || "").slice(0, 200) || "تقدر تفتحه أو تحمله من تاب الكتب والملازم"
        });
      } catch (nE) {
      }
      return NextResponse.json({ message: "تم إضافة الكتاب باللينك الخارجي", book: linkBook }, { status: 201 });
    }
    if (!filePath || String(filePath).indexOf("/api/files/") !== 0) {
      return NextResponse.json({ error: "مسار الملف مطلوب (ارفع الملف الأول)" }, { status: 400 });
    }
    var sizeNum = parseInt(String(sizeBytes == null ? 0 : sizeBytes), 10);
    if (isNaN(sizeNum) || sizeNum < 0) sizeNum = 0;
    const book = await safeWrite(function() {
      return db.book.create({
        data: {
          title: String(title).trim(),
          description: String(description || ""),
          filePath: String(filePath),
          fileName: String(fileName || ""),
          fileType: String(fileType || "application/pdf"),
          sizeBytes: sizeNum,
          /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد */
          grade: storeGrade(String(grade || "")),
          usage
        }
      });
    });
    try {
      await notifyStudents({
        /* (S-4a — توحيد الصفوف) إشعار بالاسم المعتمد */
        grade: storeGrade(String(grade || "")),
        type: "book",
        title: "📕 كتاب جديد اتضاف: " + String(title).trim(),
        body: String(description || "").slice(0, 200) || "تقدر تفتحه أو تحمله من تاب الكتب والملازم"
      });
    } catch (nE) {
    }
    return NextResponse.json({ message: "تم إضافة الكتاب", book }, { status: 201 });
  } catch (error) {
    console.error("Book create error:", error);
    return NextResponse.json({ error: "Server error: " + (error.message || String(error)) }, { status: 500 });
  }
}
export async function PATCH(request) {
  try {
    const { searchParams } = new URL(request.url);
    const adminId = searchParams.get("adminId");
    const admin = await isAdmin(adminId);
    if (!admin) {
      return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
    }
    await ensureBookTable();
    const body = await request.json();
    const id = String(body && body.id || "");
    if (!id) {
      return NextResponse.json({ error: "id مطلوب" }, { status: 400 });
    }
    var qJson = "";
    try {
      var qs = body && body.questions || null;
      if (Array.isArray(qs)) qJson = JSON.stringify(qs).substring(0, 49e4);
    } catch (eQ) {
    }
    var existing2 = null;
    try {
      existing2 = await db.book.findUnique({ where: { id } });
    } catch (e2) {
    }
    if (!existing2) {
      return NextResponse.json({ error: "الكتاب غير موجود" }, { status: 404 });
    }
    await safeWrite(function() {
      return db.book.update({ where: { id }, data: { questionsJson: qJson } });
    });
    return NextResponse.json({ success: true, count: Array.isArray(body && body.questions) ? body.questions.length : 0 });
  } catch (error) {
    console.error("Book patch error:", error);
    return NextResponse.json({ error: "Server error: " + (error.message || String(error)) }, { status: 500 });
  }
}
export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url);
    const adminId = searchParams.get("adminId");
    const admin = await isAdmin(adminId);
    if (!admin) {
      return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
    }
    await ensureBookTable();
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "id مطلوب" }, { status: 400 });
    }
    var existing = null;
    try {
      existing = await db.book.findUnique({ where: { id } });
    } catch (e) {
    }
    if (!existing) {
      return NextResponse.json({ error: "الكتاب غير موجود" }, { status: 404 });
    }
    await safeWrite(function() {
      return db.book.delete({ where: { id } });
    });
    try {
      var m = String(existing.filePath || "").match(/\/api\/files\/([\w-]+)/);
      if (m && m[1]) {
        await db.media.deleteMany({ where: { id: m[1] } });
      }
    } catch (mediaErr) {
      console.error("Book media cleanup error:", mediaErr);
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Book delete error:", error);
    return NextResponse.json({ error: "Server error: " + (error.message || String(error)) }, { status: 500 });
  }
}

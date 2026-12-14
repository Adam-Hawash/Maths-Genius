// @ts-nocheck
import { NextResponse } from "next/server";
import { verifyStudentRequest } from "@/lib/student-session";
import { db } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";
export const runtime = "nodejs";
export const maxDuration = 120;
var MAX_CHUNK_BYTES = 5 * 1024 * 1024;
var MAX_TOTAL_BYTES = 120 * 1024 * 1024;
var MAX_CHUNKS = 150;
var _tableReady = null;
function ensureChunkTable() {
  if (!_tableReady) {
    _tableReady = async function() {
      try {
        await db.$executeRawUnsafe(
          `CREATE TABLE IF NOT EXISTS UploadChunk (id TEXT PRIMARY KEY, "uploadId" TEXT NOT NULL, "chunkIndex" INTEGER NOT NULL, "totalChunks" INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '', "fileName" TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'general', "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`
        );
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe('CREATE UNIQUE INDEX IF NOT EXISTS UploadChunk_uploadId_chunkIndex_key ON UploadChunk ("uploadId", "chunkIndex")');
      } catch (e) {
      }
      try {
        await db.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS UploadChunk_uploadId_idx ON UploadChunk ("uploadId")');
      } catch (e) {
      }
    }();
  }
  return _tableReady;
}
var _lastCleanup = 0;
async function cleanupStale() {
  var now = Date.now();
  if (now - _lastCleanup < 10 * 60 * 1e3) return;
  _lastCleanup = now;
  try {
    await db.$executeRawUnsafe("DELETE FROM UploadChunk WHERE createdAt < datetime('now', '-3 hours')");
  } catch (e) {
  }
}
function guessMime(fileName, fallback) {
  var f = String(fileName || "").toLowerCase();
  if (f.indexOf(".pdf") !== -1) return "application/pdf";
  if (f.indexOf(".png") !== -1) return "image/png";
  if (f.indexOf(".webp") !== -1) return "image/webp";
  if (f.indexOf(".gif") !== -1) return "image/gif";
  if (f.indexOf(".jpg") !== -1 || f.indexOf(".jpeg") !== -1) return "image/jpeg";
  if (f.indexOf(".webm") !== -1) return "video/webm";
  if (f.indexOf(".mp4") !== -1) return "video/mp4";
  if (f.indexOf(".mov") !== -1) return "video/quicktime";
  if (f.indexOf(".m4a") !== -1) return "audio/mp4";
  if (f.indexOf(".mp3") !== -1) return "audio/mpeg";
  if (f.indexOf(".wav") !== -1) return "audio/wav";
  if (f.indexOf(".doc") !== -1) return "application/msword";
  if (f.indexOf(".docx") !== -1) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  return fallback || "application/octet-stream";
}
var _assembling = {};
async function tryAssemble(uploadId, fileName, category) {
  if (_assembling[uploadId]) return null;
  _assembling[uploadId] = true;
  try {
    var rows = await db.$queryRawUnsafe(
      'SELECT "chunkIndex", data, "totalChunks", "fileName" FROM UploadChunk WHERE "uploadId" = ? ORDER BY "chunkIndex" ASC',
      uploadId
    );
    if (!rows || rows.length === 0) return { error: "مفيش أجزاء محفوظة للرفع ده — ابدأ من الأول" };
    var total = parseInt(String(rows[0].totalChunks || 0), 10) || rows.length;
    if (rows.length < total) return null;
    var have = {};
    for (var i = 0; i < rows.length; i++) {
      have[parseInt(String(rows[i].chunkIndex), 10)] = String(rows[i].data || "");
    }
    var b64Parts = [];
    for (var ci = 0; ci < total; ci++) {
      var p = have[ci];
      if (p == null) return null;
      b64Parts.push(p);
    }
    var b64 = b64Parts.join("");
    var safeName = String(fileName || rows[0].fileName || "upload");
    var mime = guessMime(safeName, "");
    var buf;
    try {
      buf = Buffer.from(b64, "base64");
    } catch (e) {
      try {
        await db.$executeRawUnsafe('DELETE FROM UploadChunk WHERE "uploadId" = ?', uploadId);
      } catch (e2) {
      }
      return { error: "بيانات الملف تالفة — جرب تاني" };
    }
    var sizeTotal = buf.length;
    if (sizeTotal <= 0) {
      try {
        await db.$executeRawUnsafe('DELETE FROM UploadChunk WHERE "uploadId" = ?', uploadId);
      } catch (e2) {
      }
      return { error: "الملف فاضي — جرب تاني" };
    }
    if (sizeTotal > MAX_TOTAL_BYTES) {
      try {
        await db.$executeRawUnsafe('DELETE FROM UploadChunk WHERE "uploadId" = ?', uploadId);
      } catch (e) {
      }
      return { error: "الملف أكبر من الحد المسموح (" + Math.round(MAX_TOTAL_BYTES / 1024 / 1024) + " ميجا)" };
    }
    var mediaId = crypto.randomUUID().replace(/[^a-zA-Z0-9-]/g, "");
    await db.media.create({
      data: {
        id: mediaId,
        filename: safeName,
        filePath: "/api/files/" + mediaId,
        fileType: mime,
        fileSize: String(sizeTotal),
        data: b64,
        category: String(category || "general").substring(0, 32)
      }
    });
    try {
      await db.$executeRawUnsafe('DELETE FROM UploadChunk WHERE "uploadId" = ?', uploadId);
    } catch (e) {
    }
    return {
      done: true,
      filePath: "/api/files/" + mediaId,
      fileType: mime,
      filename: safeName,
      size: sizeTotal
    };
  } catch (e) {
    console.error("[upload/chunk] assemble error:", e && e.message);
    return { error: "فشل تجميع الملف: " + String(e && e.message || e) };
  } finally {
    delete _assembling[uploadId];
  }
}
export async function POST(request) {
  try {
    var admGate = await verifyAdminRequest();
    await ensureChunkTable();
    cleanupStale();
    var contentType = request.headers.get("content-type") || "";
    if (contentType.indexOf("application/json") !== -1) {
      var jbody = await request.json().catch(function() {
        return null;
      });
      if (jbody && jbody.finalize) {
        var fUp = String(jbody.uploadId || "").substring(0, 80);
        if (!fUp) return NextResponse.json({ error: "uploadId مطلوب" }, { status: 400 });
        var fRows = await db.$queryRawUnsafe(
          'SELECT "fileName", category FROM UploadChunk WHERE "uploadId" = ? LIMIT 1',
          fUp
        );
        var fCat = String(jbody.category || fRows[0] && fRows[0].category || "general");
        if (!admGate && fCat !== "homework-answers") {
          return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
        }
        var fRes = await tryAssemble(fUp, String(jbody.fileName || fRows[0] && fRows[0].fileName || ""), fCat);
        if (!fRes) return NextResponse.json({ done: false, received: 0, message: "الأجزاء لسه ناقصة" });
        if (fRes.error) return NextResponse.json({ error: fRes.error }, { status: 400 });
        return NextResponse.json(fRes);
      }
      return NextResponse.json({ error: "طلب غير مفهوم" }, { status: 400 });
    }
    var fd = await request.formData();
    var file = fd.get("file");
    var uploadId = String(fd.get("uploadId") || "").substring(0, 80);
    var chunkIndex = parseInt(String(fd.get("chunkIndex") || "0"), 10);
    var totalChunks = parseInt(String(fd.get("totalChunks") || "1"), 10);
    var fileName = String(fd.get("fileName") || file && file.name || "upload");
    var category = String(fd.get("category") || "general").substring(0, 32);
    /* التحصين v3: رفع إجابات الواجبات = طالب بجلسة موقعة أو أدمن —
       مش أي حد (كانت فتحة رفع عامة للكل) */
    var hwStudentGate = false;
    if (!admGate && category === "homework-answers") {
      try {
        hwStudentGate = !!(await verifyStudentRequest());
      } catch (eHwS) {
        hwStudentGate = false;
      }
    }
    if (!admGate && !hwStudentGate) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول مطلوب" }, { status: 401 });
    }
    if (!uploadId || !/^[\w-]{6,80}$/.test(uploadId)) {
      return NextResponse.json({ error: "uploadId غير صالح" }, { status: 400 });
    }
    if (isNaN(chunkIndex) || chunkIndex < 0 || chunkIndex >= MAX_CHUNKS) {
      return NextResponse.json({ error: "رقم الجزء غير صالح" }, { status: 400 });
    }
    if (isNaN(totalChunks) || totalChunks < 1 || totalChunks > MAX_CHUNKS) {
      return NextResponse.json({ error: "عدد الأجزاء غير صالح" }, { status: 400 });
    }
    if (chunkIndex >= totalChunks) {
      return NextResponse.json({ error: "رقم الجزء أكبر من إجمالي الأجزاء" }, { status: 400 });
    }
    if (!file || !(file.size > 0)) {
      return NextResponse.json({ error: "الجزء فاضي — جرب تاني" }, { status: 400 });
    }
    if (file.size > MAX_CHUNK_BYTES) {
      return NextResponse.json({ error: "الجزء أكبر من الحد المسموح — قلّل حجم الجزء" }, { status: 400 });
    }
    var ab = await file.arrayBuffer();
    var b64 = Buffer.from(new Uint8Array(ab)).toString("base64");
    await db.$executeRawUnsafe(
      'INSERT INTO UploadChunk (id, "uploadId", "chunkIndex", "totalChunks", data, "fileName", category, "createdAt") VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT("uploadId", "chunkIndex") DO UPDATE SET data = excluded.data, "totalChunks" = excluded."totalChunks", "fileName" = excluded."fileName", category = excluded.category',
      crypto.randomUUID(),
      uploadId,
      chunkIndex,
      totalChunks,
      b64,
      fileName,
      category
    );
    var countRows = await db.$queryRawUnsafe(
      'SELECT COUNT(*) AS n FROM UploadChunk WHERE "uploadId" = ?',
      uploadId
    );
    var received = parseInt(String(countRows[0] && countRows[0].n || 0), 10);
    if (received < totalChunks) {
      return NextResponse.json({ done: false, received, totalChunks });
    }
    var res = await tryAssemble(uploadId, fileName, category);
    if (!res) {
      return NextResponse.json({ done: false, received, totalChunks });
    }
    if (res.error) return NextResponse.json({ error: res.error }, { status: 400 });
    return NextResponse.json(res);
  } catch (error) {
    console.error("[upload/chunk] error:", error);
    return NextResponse.json({ error: "Error: " + (error && error.message ? error.message : "Unknown") }, { status: 500 });
  }
}

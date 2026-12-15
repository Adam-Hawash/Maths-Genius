// @ts-nocheck
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { ensureArenaTables } from "@/lib/arena";
import { signVideoToken, mediaIdFromPath } from "@/lib/video-guard-server";
export const runtime = "nodejs";
function youTubeIdOf(url) {
  var m = String(url || "").match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|v\/|shorts\/|live\/))([\w-]{11})/);
  return m ? m[1] : null;
}
async function playableVideoUrl(rawUrl, videoType, requesterId) {
  if (!rawUrl) return "";
  if (videoType === "file") {
    var mid = mediaIdFromPath(rawUrl);
    if (!mid) return "";
    var req = String(requesterId || "anon");
    return "/api/files/" + mid + "?token=" + (await signVideoToken(mid, req)) + "&req=" + encodeURIComponent(req);
  }
  return rawUrl;
}
async function mapChallenge(c, includeAnswer, requesterId) {
  var options = [];
  try {
    options = JSON.parse(String(c.options || "[]"));
  } catch (e) {
  }
  var closesAt = c.closesAt ? String(c.closesAt) : null;
  var closedByTime = closesAt ? new Date(closesAt).getTime() <= Date.now() : false;
  var out = {
    id: c.id,
    title: String(c.title || ""),
    question: String(c.question || ""),
    options,
    points: Number(c.points || 30),
    durationMin: Number(c.durationMin || 0),
    active: !!Number(c.active || 0) && !closedByTime,
    closesAt,
    createdAt: String(c.createdAt || "")
  };
  if (includeAnswer) out.correctIndex = Number(c.correctIndex || 0);
  var vType = String(c.videoType || "");
  var vUrl = await playableVideoUrl(String(c.videoUrl || ""), vType, requesterId || "anon");
  if (vUrl) {
    out.videoUrl = vUrl;
    out.videoType = vType;
  }
  return out;
}
export async function GET(request) {
  try {
    await ensureArenaTables();
    var url = new URL(request.url);
    var studentId = String(url.searchParams.get("studentId") || "");
    var rows = await db.$queryRawUnsafe("SELECT * FROM TeacherChallenge ORDER BY createdAt DESC LIMIT 30");
    var active = null;
    var history = [];
    for (var i = 0; i < (rows || []).length; i++) {
      var mapped = await mapChallenge(rows[i], false, studentId);
      if (!active && mapped.active) active = mapped;
      if (mapped.id !== (active && active.id)) history.push({
        id: mapped.id,
        title: mapped.title,
        active: mapped.active,
        points: mapped.points,
        createdAt: mapped.createdAt
      });
    }
    var leaderboard = [];
    var myEntry = null;
    if (active) {
      var entries = await db.$queryRawUnsafe(
        "SELECT * FROM ChallengeEntry WHERE challengeId = ? ORDER BY correct DESC, timeMs ASC, createdAt ASC LIMIT 50",
        active.id
      );
      /* (و135) الاسم مرة واحدة — حماية إضافية: لو نفس الطالب له أكثر
         من إجابة متسجلة بنفس الخطأ، بنعرض أفضلها بس بالحرف بطلب المستر */
      var seenEntryKey = {};
      var rank = 0;
      for (var e = 0; e < (entries || []).length; e++) {
        var en = entries[e];
        var eSid = String(en.studentId || "").trim();
        var eName = String(en.name || "طالب").trim();
        var eKey = en.isTeacher ? "t" : eSid ? "s:" + eSid : "n:" + eName;
        if (seenEntryKey[eKey]) continue;
        seenEntryKey[eKey] = 1;
        rank++;
        leaderboard.push({
          rank,
          name: eName,
          isTeacher: !!Number(en.isTeacher || 0),
          correct: !!Number(en.correct || 0),
          timeMs: Number(en.timeMs || 0),
          choice: Number(en.choice),
          createdAt: String(en.createdAt || "")
        });
        if (studentId && eSid === studentId) {
          myEntry = { choice: Number(en.choice), correct: !!Number(en.correct || 0), timeMs: Number(en.timeMs || 0) };
        }
      }
    }
    return NextResponse.json({ ok: true, active, leaderboard, history, myEntry });
  } catch (e2) {
    console.error("[arena/challenges GET] failed:", String(e2 && e2.message || e2));
    return NextResponse.json({ ok: false, error: "مشكلة في تحميل تحدي المستر" }, { status: 500 });
  }
}
export async function POST(request) {
  try {
    await ensureArenaTables();
    var body = await request.json().catch(function() {
      return {};
    });
    var action = String(body.action || "");
    if (action === "create") {
      var title = String(body.title || "").trim().slice(0, 120);
      var question = String(body.question || "").trim().slice(0, 1200);
      var options = Array.isArray(body.options) ? body.options.map(function(o) {
        return String(o || "").trim();
      }).slice(0, 4) : [];
      var correctIndex = Number(body.correctIndex);
      if (!title || !question || options.length < 2 || options.some(function(o) {
        return !o;
      })) {
        return NextResponse.json({ ok: false, error: "كمّل بيانات التحدي: عنوان + سؤال + اختيارين على الأقل" }, { status: 400 });
      }
      if (!(correctIndex >= 0 && correctIndex < options.length)) correctIndex = 0;
      var points = Math.max(10, Math.min(Number(body.points) || 30, 200));
      var durationMin = Math.max(0, Math.min(Number(body.durationMin) || 0, 10080));
      var videoType = String(body.videoType || "") === "youtube" || String(body.videoType || "") === "file" ? String(body.videoType) : "";
      var videoUrl = String(body.videoUrl || "").trim().slice(0, 600);
      if (videoUrl && videoType === "youtube" && !youTubeIdOf(videoUrl)) {
        return NextResponse.json({ ok: false, error: "لينك اليوتيوب مش صحيح — الصق اللينك كامل من يوتيوب" }, { status: 400 });
      }
      if (videoUrl && videoType === "file" && !/^\/api\/files\/[\w-]+$/.test(videoUrl)) {
        return NextResponse.json({ ok: false, error: "مسار ملف الفيديو مش صحيح — ارفع الفيديو تاني" }, { status: 400 });
      }
      if (!videoUrl) videoType = "";
      try {
        await safeWrite(function() {
          return db.$executeRawUnsafe("UPDATE TeacherChallenge SET active = 0, updatedAt = CURRENT_TIMESTAMP WHERE active = 1");
        });
      } catch (e) {
      }
      var id = "tch_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      var closesAt = durationMin > 0 ? new Date(Date.now() + durationMin * 60 * 1e3).toISOString() : null;
      await safeWrite(function() {
        return db.$executeRawUnsafe(
          "INSERT INTO TeacherChallenge (id, title, question, options, correctIndex, points, durationMin, active, closesAt, videoUrl, videoType, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
          id,
          title,
          question,
          JSON.stringify(options),
          correctIndex,
          points,
          durationMin,
          closesAt,
          videoUrl,
          videoType
        );
      });
      return NextResponse.json({ ok: true, id });
    }
    var id2 = String(body.id || "");
    if (action === "close" || action === "reopen" || action === "delete") {
      if (!id2) return NextResponse.json({ ok: false, error: "محددش التحدي" }, { status: 400 });
      if (action === "delete") {
        await safeWrite(function() {
          return db.$executeRawUnsafe("DELETE FROM ChallengeEntry WHERE challengeId = ?", id2);
        });
        await safeWrite(function() {
          return db.$executeRawUnsafe("DELETE FROM TeacherChallenge WHERE id = ?", id2);
        });
        return NextResponse.json({ ok: true });
      }
      var act = action === "open" ? 1 : 0;
      if (action === "reopen") {
        try {
          await safeWrite(function() {
            return db.$executeRawUnsafe("UPDATE TeacherChallenge SET active = 0 WHERE active = 1");
          });
        } catch (e) {
        }
        act = 1;
      } else {
        act = 0;
      }
      await safeWrite(function() {
        return db.$executeRawUnsafe("UPDATE TeacherChallenge SET active = ?, closesAt = NULL, updatedAt = CURRENT_TIMESTAMP WHERE id = ?", act, id2);
      });
      return NextResponse.json({ ok: true });
    }
    if (action === "teacherJoin") {
      if (!id2) return NextResponse.json({ ok: false, error: "محددش التحدي" }, { status: 400 });
      var rows2 = await db.$queryRawUnsafe("SELECT * FROM TeacherChallenge WHERE id = ? LIMIT 1", id2);
      if (!rows2 || rows2.length === 0) return NextResponse.json({ ok: false, error: "التحدي مش موجود" }, { status: 404 });
      var ch = rows2[0];
      var already = await db.$queryRawUnsafe("SELECT id FROM ChallengeEntry WHERE challengeId = ? AND isTeacher = 1 LIMIT 1", id2);
      if (already && already.length > 0) {
        return NextResponse.json({ ok: false, error: "انت نازل في التحدي ده بالفعل" }, { status: 409 });
      }
      var eid = "ent_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      await safeWrite(function() {
        return db.$executeRawUnsafe(
          "INSERT INTO ChallengeEntry (id, challengeId, studentId, name, isTeacher, choice, correct, timeMs, createdAt) VALUES (?, ?, '', 'المستر وائل 👨‍🏫', 1, ?, 1, ?, CURRENT_TIMESTAMP)",
          eid,
          id2,
          Number(ch.correctIndex || 0),
          Math.floor(Math.random() * 4e3) + 2e3
        );
      });
      return NextResponse.json({ ok: true });
    }
    if (action === "deleteEntry") {
      await safeWrite(function() {
        return db.$executeRawUnsafe("DELETE FROM ChallengeEntry WHERE id = ?", String(body.entryId || ""));
      });
      return NextResponse.json({ ok: true });
    }
    if (action === "setVideo") {
      if (!id2) return NextResponse.json({ ok: false, error: "محددش التحدي" }, { status: 400 });
      var svType = String(body.videoType || "");
      var svUrl = String(body.videoUrl || "").trim().slice(0, 600);
      if (svUrl) {
        if (svType !== "youtube" && svType !== "file") {
          return NextResponse.json({ ok: false, error: "نوع الفيديو مش معروف" }, { status: 400 });
        }
        if (svType === "youtube" && !youTubeIdOf(svUrl)) {
          return NextResponse.json({ ok: false, error: "لينك اليوتيوب مش صحيح — الصق اللينك كامل من يوتيوب" }, { status: 400 });
        }
        if (svType === "file" && !/^\/api\/files\/[\w-]+$/.test(svUrl)) {
          return NextResponse.json({ ok: false, error: "مسار ملف الفيديو مش صحيح — ارفع الفيديو تاني" }, { status: 400 });
        }
      } else {
        svType = "";
      }
      await safeWrite(function() {
        return db.$executeRawUnsafe("UPDATE TeacherChallenge SET videoUrl = ?, videoType = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ?", svUrl, svType, id2);
      });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ ok: false, error: "أكشن غير معروف" }, { status: 400 });
  } catch (e) {
    console.error("[arena/challenges POST] failed:", String(e && e.message || e));
    return NextResponse.json({ ok: false, error: "مشكلة في تنفيذ الطلب" }, { status: 500 });
  }
}

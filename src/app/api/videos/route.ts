import { NextResponse } from "next/server";
import { notifyStudents } from "@/lib/notify";
import { notifyParentsOfNewContent } from "@/lib/parent-notify";
import { db, safeWrite } from "@/lib/db";
import { isAdmin, getStudentAnyStatus, safeThumb, getYouTubeId, mediaIdFromPath, ensureVideoTable } from "@/lib/video-guard-server";
import { gradeWhere, storeGrade } from "@/lib/grade-names";
import crypto from "crypto";
export const dynamic = "force-dynamic";
function isDirectMedia(u) {
  if (!u) return false;
  const s = String(u).trim();
  if (!/^https?:\/\//i.test(s) && !s.startsWith("/")) return false;
  return /\.(mp4|webm|m3u8|mov|ogg|ogv)(\?.*)?$/i.test(s);
}
function stripVideo(v) {
  const kind = getYouTubeId(v.url || "") ? "youtube" : mediaIdFromPath(v.filePath || "") ? "file" : isDirectMedia(v.url) ? "file" : v.url ? "link" : "none";
  return { ...v, url: "", filePath: "", kind, thumb: safeThumb(v) };
}
export async function GET(request) {
  try {
    await ensureVideoTable();
    const { searchParams } = new URL(request.url);
    const grade = searchParams.get("grade");
    const keyword = searchParams.get("keyword");
    const page = parseInt(searchParams.get("page") || "1");
    const pageSize = parseInt(searchParams.get("pageSize") || "20");
    const adminId = searchParams.get("adminId");
    const studentId = searchParams.get("studentId");
    const studentIdSent = Boolean(String(studentId || "").trim());
    const admin = await isAdmin(adminId);
    const student = admin ? null : await getStudentAnyStatus(studentId);
    if (studentIdSent && !admin && !student) {
      console.warn("[videos] studentId=" + String(studentId).slice(0, 10) + "… مش موجود في القاعدة — العرض ماشي بشخصية طالب بلا أي إخفاء (ر17: كل الفيديوهات لكل الطلاب)");
    }
    const studentContext = Boolean(admin || student || studentIdSent);
    const where = {};
    if (grade) where.grade = gradeWhere(grade);
    if (keyword) {
      where.OR = [
        { title: { contains: keyword } }
      ];
    }
    if (!admin && !studentContext) where.price = 0;
    const [videos, total] = await Promise.all([
      db.video.findMany({
        where,
        /* (2026-ص) الترتيب اليدوي أولاً (لو المستر رتب الدروس ب▲▼)، وبعدها
           السلوك القديم زي ما هو: الأحدث أولًا. أجزاء الدرس المتعدد بيترتبوا
           جوه الواجهة بـ orderIndex. */
        orderBy: [{ sortIndex: "asc" }, { createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize
      }),
      db.video.count({ where })
    ]);
    let visibleVideos = videos;
    if (!admin && student) {
      try {
        var schedRows = await db.$queryRawUnsafe("SELECT videoId, groupId, unlockAt FROM VideoGroupSchedule");
        if (schedRows && schedRows.length > 0) {
          var plansByVideo = {};
          for (var ri = 0; ri < schedRows.length; ri++) {
            var row = schedRows[ri];
            var vid = String(row.videoId || "");
            if (!plansByVideo[vid]) plansByVideo[vid] = [];
            plansByVideo[vid].push({ groupId: String(row.groupId || ""), unlockAt: row.unlockAt || null });
          }
          var myGroup = String(student.groupId || "");
          var nowMs = Date.now();
          visibleVideos = visibleVideos.filter(function(v) {
            var plans = plansByVideo[v.id];
            if (!plans || plans.length === 0) return true;
            if (!myGroup) return false;
            for (var pi = 0; pi < plans.length; pi++) {
              if (plans[pi].groupId !== myGroup) continue;
              if (!plans[pi].unlockAt) return true;
              var t = new Date(plans[pi].unlockAt).getTime();
              if (isNaN(t)) return true;
              if (nowMs >= t) return true;
              return false;
            }
            return false;
          });
        }
      } catch (gErr) {
        console.error("Videos group-schedule filter error:", gErr);
      }
    }
    try {
      const missingDur = visibleVideos.filter(function(v) {
        return !v.durationSec;
      }).map(function(v) {
        return v.id;
      });
      if (missingDur.length > 0) {
        const progs = await db.videoProgress.findMany({
          where: { videoId: { in: missingDur }, totalSeconds: { gt: 9, lt: 36e3 } },
          select: { videoId: true, totalSeconds: true }
        });
        const bestDur = {};
        for (const p of progs) {
          const s = Math.round(Number(p.totalSeconds) || 0);
          if (s > (bestDur[p.videoId] || 0)) bestDur[p.videoId] = s;
        }
        const durIds = Object.keys(bestDur);
        if (durIds.length > 0) {
          await Promise.all(durIds.map(function(id) {
            return db.video.updateMany({ where: { id, durationSec: { lt: bestDur[id] } }, data: { durationSec: bestDur[id] } }).catch(function() {
            });
          }));
          for (const v of visibleVideos) {
            if (bestDur[v.id]) v.durationSec = bestDur[v.id];
          }
        }
      }
    } catch (durErr) {
      console.error("Videos duration backfill error:", durErr);
    }
    const safeVideos = admin ? visibleVideos : visibleVideos.map(stripVideo);
    return NextResponse.json({
      videos: safeVideos,
      total: admin ? total : visibleVideos.length,
      page,
      pageSize,
      totalPages: Math.ceil((admin ? total : visibleVideos.length) / pageSize)
    });
  } catch (error) {
    console.error("Videos fetch error:", error);
    return NextResponse.json({ error: "قائمة الفيديوهات ما قدرتش تتحمل — السبب التقني: " + String(error && error.message || error).slice(0, 160) }, { status: 500 });
  }
}
export async function POST(request) {
  const errOut = (msg, status = 500) => NextResponse.json({ error: msg }, { status });
  try {
    const body = await request.json();
    const { title, url, grade, filePath, fileType, thumbnail, price, adminId } = body;
    const isMulti = Boolean(body.isMulti);
    let finalGroupKey = String(body.groupKey || "").trim();
    let orderIndex = Number(body.orderIndex);
    if (isMulti || finalGroupKey) {
      if (!finalGroupKey) finalGroupKey = "L" + crypto.randomBytes(6).toString("hex");
      if (!Number.isFinite(orderIndex) || orderIndex < 0) {
        try {
          const last = await db.video.findFirst({
            where: { groupKey: finalGroupKey },
            orderBy: { orderIndex: "desc" },
            select: { orderIndex: true }
          });
          orderIndex = (last && Number.isFinite(last.orderIndex) ? last.orderIndex : -1) + 1;
        } catch {
          orderIndex = 0;
        }
      }
    } else {
      finalGroupKey = "";
      orderIndex = 0;
    }
    if (!await isAdmin(adminId)) {
      return errOut("مسموح للأدمن بس — سجل الدخول من الأول", 401);
    }
    if (!title || !String(title).trim()) {
      return errOut("لازم تكتب عنوان الدرس الأول", 400);
    }
    if (!grade) {
      return errOut("لازم تختار الصف الدراسي الأول", 400);
    }
    const finalUrl = String(url || "").trim();
    if (!finalUrl && !filePath) {
      return errOut("لازم لينك فيديو (يوتيوب أو أي موقع) أو ملف فيديو مرفوع — دوس واحدة منهم الأول", 400);
    }
    let newSortIndex = 0;
    try {
      let inherited = false;
      if (finalGroupKey && !isMulti) {
        const grpPart = await db.video.findFirst({
          where: { groupKey: finalGroupKey },
          orderBy: { sortIndex: "asc" },
          select: { sortIndex: true }
        });
        if (grpPart && Number(grpPart.sortIndex) !== 0) {
          newSortIndex = Number(grpPart.sortIndex) || 0;
          inherited = true;
        }
      }
      if (!inherited) {
        const agg = await db.video.aggregate({ _min: { sortIndex: true }, where: { grade: gradeWhere(String(grade)) } });
        const minSort = Number(agg._min && agg._min.sortIndex || 0);
        newSortIndex = minSort - 1;
      }
    } catch {
    }
    let finalThumb = String(thumbnail || "").trim();
    if (!finalThumb) {
      const ytId = getYouTubeId(finalUrl);
      if (ytId) finalThumb = "https://i.ytimg.com/vi/" + ytId + "/hqdefault.jpg";
    }
    await ensureVideoTable();
    let video = null;
    try {
      video = await safeWrite(function() {
        return db.video.create({
          data: {
            title: String(title).trim(),
            url: finalUrl,
            /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد الكامل */
            grade: storeGrade(grade),
            filePath: filePath || "",
            fileType: fileType || "",
            thumbnail: finalThumb,
            price: Number(price) || 0,
            groupKey: finalGroupKey,
            orderIndex: orderIndex || 0,
            sortIndex: newSortIndex
          }
        });
      });
    } catch (createErr) {
      const code = String(createErr && createErr.code ? createErr.code : "");
      const raw = String(createErr && createErr.message || createErr || "");
      console.error("Video create error:", raw);
      if (code === "P2021") {
        return errOut("جدول الفيديوهات مش موجود في قاعدة البيانات — دوس حفظ تاني بعد ثانية (الترميم الأوتوماتيك هيشتغل)، ولو فضلت المشكلة كلمني", 500);
      }
      if (code === "P2022" || raw.indexOf("no such column") !== -1) {
        return errOut("في عمود ناقص في جدول الفيديوهات بالقاعدة — جرب تاني بعد ثانية (الترميم الأوتوماتيك بيتكفل)، ولو فضلت المشكلة كلمني", 500);
      }
      if (raw.indexOf("database is locked") !== -1 || raw.indexOf("SQLITE_BUSY") !== -1) {
        return errOut("قاعدة البيانات كانت مشغولة لحظة الحفظ — جرب تاني كام ثانية وهتنجح", 503);
      }
      return errOut("الفيديو ما اتضافش — السبب التقني: " + (raw.slice(0, 160) || "غير معروف"), 500);
    }
    try {
      await notifyStudents({ grade: String(grade || ""), type: "video", title: "🎬 فيديو جديد: " + String(title).trim(), body: "اتضاف فيديو جديد لصفك — الحق اتفرج عليه من تاب الدروس" });
      await notifyParentsOfNewContent({ grade: String(grade || ""), kind: "video", title: String(title).trim(), body: "نزل فيديو جديد لصف ابنك — شوفه من شاشة ولي الأمر" });
    } catch (nE) {
    }
    return NextResponse.json({ message: "Video added", video }, { status: 201 });
  } catch (error) {
    const raw = String(error && error.message || error || "");
    console.error("Video create error:", raw);
    if (raw.indexOf("JSON") !== -1 || raw.indexOf("json") !== -1) {
      return errOut("البيانات المتبعتة مش سليمة — جرب تحمّل الصفحة تاني وتعبّي الفورم من الأول", 400);
    }
    return errOut("الفيديو ما اتضافش — السبب التقني: " + raw.slice(0, 160), 500);
  }
}

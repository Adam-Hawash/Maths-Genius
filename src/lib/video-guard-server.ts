import crypto from "crypto";
import { db } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";
/* التحصين v3 (برومبت الأمن الحرفي البند 4): مفيش سر افتراضي ثابت في الكود —
   القيمة الثابتة القديمة كانت تعني أي حد يقرأ الكود العام يقدر يزوّر
   توكنات تشغيل الفيديو. الترتيب: VIDEO_TOKEN_SECRET من البيئة (>=16) →
   سر عشوائي لكل منصة في SiteConfig (يتولد مرة واحدة) → سر عشوائي مؤقت
   للعملية (أول بأمان — التوكنات تتلغي عند إعادة التشغيل بس ما تبقاش متوقعة).
   التدوير: غيّر متغير البيئة وامسح مفتاح video_token_secret من SiteConfig
   — كل التوكنات القديمة تنتلغي فورًا (الطلاب يعيدوا فتح الفيديو عادي). */
var _videoSecretChecked = false;
var _videoProcSecret = "";
async function loadVideoSecret(): Promise<string> {
  try {
    var row: any = null;
    try {
      row = await db.siteConfig.findUnique({ where: { key: "video_token_secret" } });
    } catch (e0) {
      row = null;
    }
    if (row && row.value && String(row.value).length >= 32) return String(row.value);
    var rnd = crypto.randomBytes(32).toString("hex");
    try {
      await db.siteConfig.create({ data: { key: "video_token_secret", value: rnd } });
    } catch (e1) {
      try {
        await db.siteConfig.update({ where: { key: "video_token_secret" }, data: { value: rnd } });
      } catch (e2) {
      }
    }
    return rnd;
  } catch (e) {
    return "";
  }
}
async function videoTokenSecret(): Promise<string> {
  var envSecret = String(process.env.VIDEO_TOKEN_SECRET || "");
  if (envSecret.length >= 16) return envSecret;
  if (!_videoSecretChecked) {
    _videoSecretChecked = true;
    var fromDb = await loadVideoSecret();
    if (fromDb) {
      _videoProcSecret = fromDb;
      return fromDb;
    }
  }
  if (_videoProcSecret && _videoProcSecret.length >= 32) return _videoProcSecret;
  _videoProcSecret = crypto.randomBytes(32).toString("hex");
  return _videoProcSecret;
}
export async function signVideoToken(mediaId, requesterId, ttlSeconds = 60 * 60 * 2) {
  const secret = await videoTokenSecret();
  const payload = { f: mediaId, s: requesterId, exp: Date.now() + ttlSeconds * 1e3 };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return body + "." + sig;
}
export async function verifyVideoToken(token, mediaId, requesterId) {
  if (!token) return false;
  const secret = await videoTokenSecret();
  const parts = String(token).split(".");
  if (parts.length !== 2) return false;
  const [body, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  if (sig.length !== expected.length) return false;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    return payload.f === mediaId && payload.s === requesterId && payload.exp > Date.now();
  } catch {
    return false;
  }
}
export function getYouTubeId(url) {
  if (!url) return null;
  const m = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|v\/|shorts\/|live\/))([\w-]{11})/);
  return m ? m[1] : null;
}
export function mediaIdFromPath(filePath) {
  const m = String(filePath || "").match(/\/api\/files\/([\w-]+)/);
  return m ? m[1] : "";
}
export async function isAdmin(adminId) {
  var _ignoredLegacyParam = String(adminId || "");
  try {
    var sessAdmin = await verifyAdminRequest();
    if (sessAdmin) return true;
  } catch (e) {
  }
  return false;
}
var _ticketTableReady = false;
export async function ensurePlayTicketTable(force = false) {
  if (_ticketTableReady && !force) return;
  try {
    await db.$executeRawUnsafe(
      'CREATE TABLE IF NOT EXISTS PlayTicket (id TEXT PRIMARY KEY, videoId TEXT NOT NULL, studentId TEXT DEFAULT "", createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, expiresAt DATETIME NOT NULL, consumed INTEGER NOT NULL DEFAULT 0)'
    );
    _ticketTableReady = true;
  } catch (e) {
    console.error("ensurePlayTicketTable error:", e);
  }
}
var _videoTableReady = false;
export async function ensureVideoTable(force = false) {
  if (_videoTableReady && !force) return;
  try {
    await db.$executeRawUnsafe(
      'CREATE TABLE IF NOT EXISTS Video (id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT DEFAULT "", filePath TEXT DEFAULT "", fileType TEXT DEFAULT "", thumbnail TEXT DEFAULT "", grade TEXT NOT NULL, price REAL DEFAULT 0, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)'
    );
    var cols = [
      ["url", "TEXT", "DEFAULT ''"],
      ["filePath", "TEXT", "DEFAULT ''"],
      ["fileType", "TEXT", "DEFAULT ''"],
      ["thumbnail", "TEXT", "DEFAULT ''"],
      ["price", "REAL", "DEFAULT 0"],
      ["groupKey", "TEXT", "DEFAULT ''"],
      ["orderIndex", "INTEGER", "DEFAULT 0"],
      ["durationSec", "INTEGER", "DEFAULT 0"],
      ["sortIndex", "INTEGER", "DEFAULT 0"]
    ];
    for (var i = 0; i < cols.length; i++) {
      try {
        await db.$executeRawUnsafe("ALTER TABLE Video ADD COLUMN " + cols[i][0] + " " + cols[i][1] + " " + cols[i][2]);
      } catch (eCol) {
      }
    }
    _videoTableReady = true;
  } catch (e) {
    console.error("ensureVideoTable error:", e);
  }
}
export async function getStudentAnyStatus(studentId) {
  if (!studentId) return null;
  try {
    return await db.student.findUnique({ where: { id: String(studentId) } });
  } catch {
    return null;
  }
}
export async function getActiveStudent(studentId) {
  const s = await getStudentAnyStatus(studentId);
  return s && (s.status === "approved" || s.status === "paid" || s.status === "active") ? s : null;
}
export async function computePlayback(videoId, studentId) {
  const video = await db.video.findUnique({ where: { id: videoId } });
  if (!video) return { ok: false, code: 404, reason: "الفيديو غير موجود" };
  const isFree = !video.price || Number(video.price) <= 0;
  if (isFree) return { ok: true, code: 200, reason: "free", video };
  if (!studentId) return { ok: false, code: 401, reason: "سجل الدخول الأول" };
  const student = await getActiveStudent(studentId);
  if (!student) return { ok: false, code: 401, reason: "الحساب غير مفعل" };
  try {
    const access = await db.videoAccess.findUnique({
      where: { videoId_studentId: { videoId, studentId } }
    });
    if (access) return { ok: true, code: 200, reason: "granted", video };
    const payment = await db.payment.findFirst({
      where: { studentId, videoId, status: "approved" }
    });
    if (payment) return { ok: true, code: 200, reason: "paid", video };
  } catch {
  }
  return { ok: false, code: 402, reason: "محتاج تسديد الفيديو ده الأول" };
}
export const SEQ_UNLOCK_RATIO = 0.97;
export async function isSequenceLockEnabled() {
  try {
    const row = await db.siteConfig.findUnique({ where: { key: "video_sequence_lock" } });
    return String(row && row.value || "1") !== "0";
  } catch (e) {
    return true;
  }
}
export async function checkSequentialUnlock(videoId, studentId) {
  if (!studentId) return { ok: true };
  try {
    if (!await isSequenceLockEnabled()) return { ok: true };
  } catch (e) {
  }
  try {
    const video = await db.video.findUnique({ where: { id: videoId } });
    if (!video) return { ok: true };
    const gradeVideos = await db.video.findMany({
      where: { grade: video.grade },
      orderBy: [{ sortIndex: "asc" }, { orderIndex: "asc" }, { createdAt: "asc" }],
      select: { id: true, title: true, url: true, filePath: true, fileType: true, price: true }
    });
    var plansByVideo = {};
    var myGroup = "";
    try {
      var sgRows = await db.$queryRawUnsafe("SELECT groupId FROM Student WHERE id = ? LIMIT 1", studentId);
      if (sgRows && sgRows.length > 0) myGroup = String(sgRows[0].groupId || "");
    } catch (e) {
    }
    try {
      var schedRows = await db.$queryRawUnsafe("SELECT videoId, groupId, unlockAt FROM VideoGroupSchedule");
      for (var ri = 0; ri < (schedRows || []).length; ri++) {
        var sRow = schedRows[ri];
        var sVid = String(sRow.videoId || "");
        if (!plansByVideo[sVid]) plansByVideo[sVid] = [];
        plansByVideo[sVid].push({ groupId: String(sRow.groupId || ""), unlockAt: sRow.unlockAt ? String(sRow.unlockAt) : null });
      }
    } catch (e) {
    }
    var groupVisible = function(vid) {
      var plans = plansByVideo[vid];
      if (!plans || plans.length === 0) return true;
      if (!myGroup) return false;
      for (var pi = 0; pi < plans.length; pi++) {
        if (plans[pi].groupId !== myGroup) continue;
        if (!plans[pi].unlockAt) return true;
        var t = new Date(plans[pi].unlockAt).getTime();
        if (isNaN(t)) return true;
        return Date.now() >= t;
      }
      return false;
    };
    var hiddenBySchedule = {};
    try {
      var vsRows = await db.$queryRawUnsafe("SELECT videoId, hiddenStudentIds FROM VideoSchedule");
      for (var vi = 0; vi < (vsRows || []).length; vi++) {
        var vRow = vsRows[vi];
        var hiddenIds = [];
        try {
          hiddenIds = JSON.parse(String(vRow.hiddenStudentIds || "[]"));
        } catch (e) {
        }
        if (hiddenIds.indexOf(String(studentId)) !== -1) hiddenBySchedule[String(vRow.videoId || "")] = true;
      }
    } catch (e) {
    }
    var visibleToStudent = function(vid) {
      if (hiddenBySchedule[vid]) return false;
      return groupVisible(vid);
    };
    var ratioOf = {};
    try {
      var progRows = await db.videoProgress.findMany({
        where: { studentId: String(studentId) },
        select: { videoId: true, watchedSeconds: true, totalSeconds: true }
      });
      for (var pIdx = 0; pIdx < progRows.length; pIdx++) {
        var pRow = progRows[pIdx];
        ratioOf[pRow.videoId] = pRow.totalSeconds > 0 ? pRow.watchedSeconds / pRow.totalSeconds : 0;
      }
    } catch (e) {
    }
    const idx = gradeVideos.findIndex((v) => v.id === videoId);
    if (idx <= 0) return { ok: true };
    if ((ratioOf[videoId] || 0) > 0) return { ok: true };
    var frontierIdx = -1;
    for (var fi = 0; fi < gradeVideos.length; fi++) {
      var fv = gradeVideos[fi];
      if (!visibleToStudent(fv.id)) continue;
      var fYt = Boolean(getYouTubeId(fv.url || ""));
      var fFile = Boolean(fv.filePath || fv.fileType);
      if (!fYt && !fFile) continue;
      if ((ratioOf[fv.id] || 0) > 0) frontierIdx = fi;
    }
    var blockerFound = false;
    for (let i = 0; i < idx; i++) {
      if (i <= frontierIdx) continue;
      const v = gradeVideos[i];
      if (!visibleToStudent(v.id)) continue;
      const isYT = Boolean(getYouTubeId(v.url || ""));
      const isFile = Boolean(v.filePath || v.fileType);
      if (!isYT && !isFile) continue;
      if (v.price && Number(v.price) > 0) {
        const acc = await db.videoAccess.findUnique({
          where: { videoId_studentId: { videoId: v.id, studentId: String(studentId) } }
        }).catch(() => null);
        if (!acc) {
          const pay = await db.payment.findFirst({
            where: { studentId: String(studentId), videoId: v.id, status: "approved" }
          }).catch(() => null);
          if (!pay) continue;
        }
      }
      if ((ratioOf[v.id] || 0) < SEQ_UNLOCK_RATIO) {
        blockerFound = true;
        break;
      }
    }
    if (!blockerFound) return { ok: true };
    return {
      ok: false,
      code: 423,
      reason: "الفيديو ده هيتفتح أول ما تشوف الدرس اللي قبله كامل (100%) — الدرس اللي قبله مفتوح عندك دلوقتي، كمّله الأول"
    };
  } catch (e) {
    return { ok: true };
  }
}
export function safeThumb(video) {
  if (video.thumbnail) return video.thumbnail;
  if (getYouTubeId(video.url || "")) return "/api/video-thumb/" + video.id;
  return "";
}

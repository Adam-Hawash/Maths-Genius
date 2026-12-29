// @ts-nocheck
/* ============================================================
   (و157) الحارس الأمين — القفل التصاعدي على تسجيل الدخول
   بالحرف بطلب المستر:
   «كل واحد ليه خمس مرات... استنى خمس دقايق. دخل خمس دقايق طلعت غلط
   استنى 20 دقيقه وهكذا... وانا اقدر اغير في ارقام الدقايق».

   القواعد:
   - الحساب ليه N محاولات (الافتراضي 5) — لو خلصت، القفل يبدأ.
   - المرحلة 1 = BASE دقائق (5) — كل مرحلة بعد كل ده بتتضرب في
     المضاعف (4) → 5د → 20د → 80د → وهكذا تصاعديًا للأبد.
   - بعد انتهاء أي قفل، أول محاولة غلط واحدة بترجّع المرحلة اللي بعدها
     فورًا (مش بقفل صفر) — عشان المخترق ما يقدرش يجرب كل مرحلة ببلاش.
   - الدخول الصح بيمسح العد كله من الأول.
   - الأرقام كلها من SiteConfig — الأدمن يقدر يغيرها من اللوحة:
     lockout_max_attempts (5) / lockout_base_minutes (5) / lockout_multiplier (4)

   التخزين في جدول LoginThrottle بالقاعدة (مش بالذاكرة) — فالقفل
   بيشتغل صح على كل نسخ السيرفر وبعد أي restart.
   الأزمنة مخزنة بالثواني (مش ملي ثانية) — ملي ثانية (13 رقم)
   بتقع بصمت في أعمدة INT بصيغة libsql.
   ============================================================ */
import crypto from "crypto";
import { db } from "@/lib/db";

var LOCK_FLAG = "login_throttle_table_v1";
var cfgCache = null;
var cfgCacheAt = 0;
var booted = false;

function sha(sub) {
  return crypto.createHash("sha256").update(String(sub || "")).digest("hex").slice(0, 40);
}

async function ensureTables() {
  if (booted) return;
  booted = true;
  try {
    await db.$executeRawUnsafe(
      "CREATE TABLE IF NOT EXISTS LoginThrottle (subject TEXT PRIMARY KEY, failCount INTEGER NOT NULL DEFAULT 0, lockStage INTEGER NOT NULL DEFAULT 0, lockedUntilSec INTEGER NOT NULL DEFAULT 0, totalFails INTEGER NOT NULL DEFAULT 0, updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    );
  } catch (e) {
  }
}

/* إعدادات القفل — من SiteConfig عشان الأدمن يغيرها من غير نشر */
export async function getLockoutConfig() {
  var now = Date.now();
  if (cfgCache && now - cfgCacheAt < 30000) return cfgCache;
  var cfg = { maxAttempts: 5, baseMinutes: 5, multiplier: 4 };
  try {
    var rows = await db.$queryRawUnsafe("SELECT key, value FROM SiteConfig WHERE key IN ('lockout_max_attempts','lockout_base_minutes','lockout_multiplier')");
    for (var i = 0; i < (rows || []).length; i++) {
      var k = String(rows[i].key);
      var v = parseInt(String(rows[i].value || ""), 10);
      if (!isFinite(v) || v < 1) continue;
      if (k === "lockout_max_attempts") cfg.maxAttempts = Math.min(20, Math.max(1, v));
      if (k === "lockout_base_minutes") cfg.baseMinutes = Math.min(1440, Math.max(1, v));
      if (k === "lockout_multiplier") cfg.multiplier = Math.min(100, Math.max(1, v));
    }
  } catch (e) {
  }
  cfgCache = cfg;
  cfgCacheAt = now;
  return cfg;
}

/* هل المفتاح ده مقفول حاليًا؟ — locked=true مع الدقايق المتبقية */
export async function checkLock(subject) {
  await ensureTables();
  var key = sha(subject);
  var nowSec = Math.floor(Date.now() / 1000);
  try {
    var rows = await db.$queryRawUnsafe("SELECT failCount, lockStage, lockedUntilSec FROM LoginThrottle WHERE subject = ? LIMIT 1", key);
    if (!rows || !rows.length) return { locked: false, stage: 0, minutesLeft: 0, failCount: 0 };
    var r = rows[0];
    var until = Number(r.lockedUntilSec) || 0;
    if (until > nowSec) {
      var secsLeft = until - nowSec;
      var mins = Math.ceil(secsLeft / 60);
      if (mins < 1) mins = 1;
      return { locked: true, stage: Number(r.lockStage) || 0, minutesLeft: mins, secondsLeft: secsLeft, failCount: Number(r.failCount) || 0 };
    }
    return { locked: false, stage: Number(r.lockStage) || 0, minutesLeft: 0, failCount: Number(r.failCount) || 0 };
  } catch (e) {
    return { locked: false, stage: 0, minutesLeft: 0, failCount: 0 };
  }
}

/* تسجيل محاولة غلط — لو خلصت المحاولات (أو كان في قفل قبل كده) بيقفل المرحلة الجاية فورًا */
export async function recordLoginFail(subject) {
  await ensureTables();
  var key = sha(subject);
  var cfg = await getLockoutConfig();
  var nowSec = Math.floor(Date.now() / 1000);
  try {
    var rows = await db.$queryRawUnsafe("SELECT failCount, lockStage, lockedUntilSec, totalFails FROM LoginThrottle WHERE subject = ? LIMIT 1", key);
    var failCount = 0;
    var stage = 0;
    var totalFails = 0;
    if (rows && rows.length) {
      failCount = Number(rows[0].failCount) || 0;
      stage = Number(rows[0].lockStage) || 0;
      totalFails = Number(rows[0].totalFails) || 0;
    }
    totalFails++;
    failCount++;
    /* قفل المرحلة الجاية فورًا لو: العد وصل الحد، أو كان في قفل قبل كده
       (stage > 0) — فبعد أي قفل، غلطة واحدة بترجّع القفل اللي بعده */
    if (failCount >= cfg.maxAttempts || stage > 0) {
      stage = stage + 1;
      var minutes = cfg.baseMinutes * Math.pow(cfg.multiplier, stage - 1);
      minutes = Math.min(minutes, 43200); /* حد أقصى 30 يوم */
      var untilSec = nowSec + Math.round(minutes) * 60;
      await db.$executeRawUnsafe(
        "INSERT OR REPLACE INTO LoginThrottle (subject, failCount, lockStage, lockedUntilSec, totalFails, updatedAt) VALUES (?, 0, ?, ?, ?, CURRENT_TIMESTAMP)",
        key, stage, untilSec, totalFails
      );
      return { locked: true, stage: stage, minutes: Math.round(minutes) };
    }
    await db.$executeRawUnsafe(
      "INSERT OR REPLACE INTO LoginThrottle (subject, failCount, lockStage, lockedUntilSec, totalFails, updatedAt) VALUES (?, ?, 0, 0, ?, CURRENT_TIMESTAMP)",
      key, failCount, totalFails
    );
    return { locked: false, failCount: failCount, left: Math.max(0, cfg.maxAttempts - failCount) };
  } catch (e) {
    return { locked: false, error: true };
  }
}

/* دخول ناجح — مسح كامل */
export async function recordLoginSuccess(subject) {
  await ensureTables();
  try {
    await db.$executeRawUnsafe("DELETE FROM LoginThrottle WHERE subject = ?", sha(subject));
  } catch (e) {
  }
}

export function lockMessage(minutesLeft) {
  var m = Math.max(1, Math.round(Number(minutesLeft) || 1));
  if (m >= 60) {
    var h = Math.floor(m / 60);
    var r = m % 60;
    return "الحساب مقفول مؤقتًا بسبب محاولات دخول غلط كتير — استنى " + h + (r ? " ساعة و" + r + " دقيقة" : " ساعة") + " وجرب تاني";
  }
  return "الحساب مقفول مؤقتًا بسبب محاولات دخول غلط كتير — استنى " + m + " دقيقة وجرب تاني";
}

export function lockRemainingMessage(left) {
  var n = Math.max(0, Number(left) || 0);
  if (n <= 0) return "خلصت محاولاتك — الحساب هيقفل حالًا";
  if (n === 1) return "فاضلك محاولة واحدة بس — بعدها الحساب هيقفل";
  return "فاضلك " + n + " محاولات — بعدها الحساب هيقفل مؤقتًا";
}

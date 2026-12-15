import webpush from "web-push";
import { db } from "@/lib/db";
var VAPID_PUBLIC_KEY = "BJp_5YEdBJGjPUHLwcv5RTp5LkEDtzmiZpzVMd9gUutvUahcHprcWOL1CWw-xzaXePPr9w0dDXNKJZWxtcKcCXM";
var VAPID_PRIVATE_KEY = "ZLNcl3jtDPhwJODuoFIVO5MryqkTjdjmUESlGhzm01U";
var VAPID_SUBJECT = "mailto:mathsgenius@platform.com";
var _vapidReady = false;
function ensureVapid() {
  if (_vapidReady) return;
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    _vapidReady = true;
  } catch (e) {
    console.error("[push] setVapidDetails failed:", e);
  }
}
export function getParentPushPublicKey() {
  ensureVapid();
  return VAPID_PUBLIC_KEY;
}
var _ppsTableReady = false;
export async function ensureParentPushTable(force) {
  if (_ppsTableReady && !force) return;
  try {
    await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS ParentPushSubscription (id TEXT PRIMARY KEY, parentId TEXT NOT NULL DEFAULT '', endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL DEFAULT '', auth TEXT NOT NULL DEFAULT '', userAgent TEXT NOT NULL DEFAULT '', createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
    try {
      await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_pps_parent ON ParentPushSubscription(parentId)");
    } catch (e) {
    }
    _ppsTableReady = true;
  } catch (e) {
    console.error("[push] ensure table failed (ignored):", e);
  }
}
export async function saveParentPushSubscription(parentId, sub, userAgent) {
  try {
    await ensureParentPushTable();
    var endpoint = String(sub.endpoint || "");
    if (!parentId || !endpoint) return false;
    var existing = null;
    try {
      existing = await db.parentPushSubscription.findUnique({ where: { endpoint } });
    } catch (e) {
    }
    if (existing && existing.id) {
      await db.parentPushSubscription.update({
        where: { endpoint },
        data: { parentId, p256dh: String(sub.p256dh || ""), auth: String(sub.auth || ""), userAgent: String(userAgent || "").slice(0, 250) }
      });
    } else {
      await db.parentPushSubscription.create({
        data: { parentId, endpoint, p256dh: String(sub.p256dh || ""), auth: String(sub.auth || ""), userAgent: String(userAgent || "").slice(0, 250) }
      });
    }
    return true;
  } catch (e) {
    try {
      await ensureParentPushTable(true);
      await db.parentPushSubscription.create({
        data: { parentId, endpoint: String(sub.endpoint || ""), p256dh: String(sub.p256dh || ""), auth: String(sub.auth || ""), userAgent: String(userAgent || "").slice(0, 250) }
      });
      return true;
    } catch (e2) {
      console.error("[push] save subscription failed (ignored):", e2);
      return false;
    }
  }
}
export async function deleteParentPushSubscription(endpoint) {
  try {
    await ensureParentPushTable();
    await db.parentPushSubscription.deleteMany({ where: { endpoint: String(endpoint || "") } });
  } catch (e) {
    console.error("[push] delete subscription failed (ignored):", e);
  }
}
export async function sendParentPush(parentId, payload) {
  var out = { sent: 0, failed: 0 };
  try {
    if (!parentId) return out;
    await ensureParentPushTable();
    var subs = [];
    try {
      subs = await db.parentPushSubscription.findMany({ where: { parentId: String(parentId) } });
    } catch (e) {
      subs = [];
    }
    if (!subs || !subs.length) return out;
    ensureVapid();
    var body = JSON.stringify(payload || {});
    await Promise.all(subs.map(async function(s) {
      if (!s || !s.endpoint) return;
      try {
        await Promise.race([
          webpush.sendNotification(
            { endpoint: String(s.endpoint), keys: { p256dh: String(s.p256dh || ""), auth: String(s.auth || "") } },
            body,
            { TTL: 86400 }
          ),
          new Promise(function(_, rej) {
            setTimeout(function() {
              rej(new Error("push timeout"));
            }, 8e3);
          })
        ]);
        out.sent++;
      } catch (err) {
        out.failed++;
        var status = err && err.statusCode ? Number(err.statusCode) : 0;
        if (status === 404 || status === 410) {
          try {
            await db.parentPushSubscription.deleteMany({ where: { endpoint: String(s.endpoint) } });
          } catch (eDel) {
          }
        }
        console.error("[push] send failed (ignored): status=" + status + " " + String(err && err.message || err).slice(0, 120));
      }
    }));
  } catch (e) {
    console.error("[push] sendParentPush failed (ignored):", e);
  }
  return out;
}

/* ============================================================
   (و137) إشعارات الطلاب — بالحرف بطلب المستر: «تبعت رسالة اشعار
   لكل الموبايلات، لكل الموبايلات سواء بتاعة الطلبه او اولياء
   الامور» — نفس منظومة أولياء الأمور بالظبط بس للموبايلات
   اللي سجّلت من حساب طالب.
   ============================================================ */
var _spsTableReady = false;
export async function ensureStudentPushTable(force) {
  if (_spsTableReady && !force) return;
  try {
    await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS StudentPushSubscription (id TEXT PRIMARY KEY, studentId TEXT NOT NULL DEFAULT '', endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL DEFAULT '', auth TEXT NOT NULL DEFAULT '', userAgent TEXT NOT NULL DEFAULT '', createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
    try {
      await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_sps_student ON StudentPushSubscription(studentId)");
    } catch (e) {
    }
    _spsTableReady = true;
  } catch (e) {
    console.error("[push] ensure student table failed (ignored):", e);
  }
}

async function saveStudentPushSubscriptionRaw(studentId, sub, userAgent) {
  await ensureStudentPushTable(true);
  await db.$executeRawUnsafe(
    "INSERT OR REPLACE INTO StudentPushSubscription (id, studentId, endpoint, p256dh, auth, userAgent, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
    "sps_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    String(studentId || ""),
    String(sub.endpoint || ""),
    String(sub.p256dh || ""),
    String(sub.auth || ""),
    String(userAgent || "").slice(0, 250)
  );
}

export async function saveStudentPushSubscription(studentId, sub, userAgent) {
  try {
    await ensureStudentPushTable();
    var endpoint = String(sub.endpoint || "");
    if (!studentId || !endpoint) return false;
    var existing = null;
    try {
      existing = await db.$queryRawUnsafe("SELECT id FROM StudentPushSubscription WHERE endpoint = ? LIMIT 1", endpoint);
    } catch (e) {
      existing = null;
    }
    if (existing && existing.length) {
      await db.$executeRawUnsafe(
        "UPDATE StudentPushSubscription SET studentId = ?, p256dh = ?, auth = ?, userAgent = ?, updatedAt = CURRENT_TIMESTAMP WHERE endpoint = ?",
        String(studentId), String(sub.p256dh || ""), String(sub.auth || ""), String(userAgent || "").slice(0, 250), endpoint
      );
    } else {
      await saveStudentPushSubscriptionRaw(studentId, sub, userAgent);
    }
    return true;
  } catch (e) {
    try {
      await saveStudentPushSubscriptionRaw(studentId, sub, userAgent);
      return true;
    } catch (e2) {
      console.error("[push] save student subscription failed (ignored):", e2);
      return false;
    }
  }
}

export async function deleteStudentPushSubscription(endpoint) {
  try {
    await ensureStudentPushTable();
    await db.$executeRawUnsafe("DELETE FROM StudentPushSubscription WHERE endpoint = ?", String(endpoint || ""));
  } catch (e) {
    console.error("[push] delete student subscription failed (ignored):", e);
  }
}

async function pushToMany(subs, payload) {
  var out = { sent: 0, failed: 0 };
  if (!subs || !subs.length) return out;
  ensureVapid();
  var body = JSON.stringify(payload || {});
  await Promise.all(subs.map(async function(s) {
    if (!s || !s.endpoint) return;
    try {
      await Promise.race([
        webpush.sendNotification(
          { endpoint: String(s.endpoint), keys: { p256dh: String(s.p256dh || ""), auth: String(s.auth || "") } },
          body,
          { TTL: 86400 }
        ),
        new Promise(function(_, rej) {
          setTimeout(function() {
            rej(new Error("push timeout"));
          }, 8e3);
        })
      ]);
      out.sent++;
    } catch (err) {
      out.failed++;
      var status = err && err.statusCode ? Number(err.statusCode) : 0;
      if (status === 404 || status === 410) {
        try {
          await db.$executeRawUnsafe("DELETE FROM StudentPushSubscription WHERE endpoint = ?", String(s.endpoint));
        } catch (eDel) {
        }
        try {
          await db.parentPushSubscription.deleteMany({ where: { endpoint: String(s.endpoint) } });
        } catch (eDel2) {
        }
      }
    }
  }));
  return out;
}

export async function sendStudentPush(studentId, payload) {
  var out = { sent: 0, failed: 0 };
  try {
    if (!studentId) return out;
    await ensureStudentPushTable();
    var subs = [];
    try {
      subs = await db.$queryRawUnsafe("SELECT endpoint, p256dh, auth FROM StudentPushSubscription WHERE studentId = ?", String(studentId));
    } catch (e) {
      subs = [];
    }
    return await pushToMany(subs || [], payload);
  } catch (e) {
    console.error("[push] sendStudentPush failed (ignored):", e);
  }
  return out;
}

/* كل الموبايلات المسجّلة — طلاب + أولياء أمور — للتحدي الجديد */
export async function sendPushToEveryone(payload) {
  var total = { sent: 0, failed: 0 };
  try {
    await ensureStudentPushTable();
    await ensureParentPushTable();
    var students = [];
    var parents = [];
    try {
      students = await db.$queryRawUnsafe("SELECT endpoint, p256dh, auth FROM StudentPushSubscription");
    } catch (e1) {
      students = [];
    }
    try {
      parents = await db.parentPushSubscription.findMany({});
    } catch (e2) {
      parents = [];
    }
    var all = (students || []).concat((parents || []).map(function(p) {
      return { endpoint: p.endpoint, p256dh: p.p256dh, auth: p.auth };
    }));
    total = await pushToMany(all, payload);
  } catch (e) {
    console.error("[push] sendPushToEveryone failed (ignored):", e);
  }
  return total;
}

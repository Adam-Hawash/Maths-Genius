// @ts-nocheck
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
var SECRET_CONFIG_KEYS = ["admin_session_secret", "msg_channel", "session_secret"];
function normKey(key) {
  return String(key || "").toLowerCase().replace(/[\s_-]+/g, "");
}
var SECRET_KEY_PATTERN = /apikey|secret|token|password|webhook|private|bearer|credential|vapidprivate/i;
var SYSTEM_KEYS = ["adminsessionsecret", "sessionsecretv1", "pwdsecurev1", "pwdforcereset", "deviceresetv5", "adminsecretrotatedv1", "msgchannel"];
var JUNK_KEYS = ["id", "isadmin", "role", "name", "totalpoints", "testcheckonly"];
function isSecretKey(key) {
  var k = normKey(key);
  if (SECRET_CONFIG_KEYS.indexOf(String(key || "")) !== -1) return true;
  if (SYSTEM_KEYS.indexOf(k) !== -1) return true;
  if (JUNK_KEYS.indexOf(k) !== -1) return true;
  return SECRET_KEY_PATTERN.test(k);
}
export async function GET() {
  try {
    var configs = await db.siteConfig.findMany({ orderBy: { updatedAt: "desc" } });
    var safe = configs.filter(function(c) {
      return !isSecretKey(c.key);
    });
    return NextResponse.json(safe);
  } catch (error) {
    return NextResponse.json({ error: "Failed to fetch configs" }, { status: 500 });
  }
}
export async function PUT(request) {
  try {
    /* التحصين v2: كتابة إعدادات الحماية — 10/دقيقة (الصلاحية موجودة قبل كده) */
    var scBlocked = rateLimitRequest(request, { key: "site-config-w:ip:" + clientIp(request), limit: 10, message: "طلبات كتابة كتيرة أوي — استنى دقيقة" });
    if (scBlocked) return scBlocked;
    var admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    const { key, value } = await request.json();
    const updated = await db.siteConfig.upsert({
      where: { key },
      update: { value, updatedAt: /* @__PURE__ */ new Date() },
      create: { key, value }
    });
    return NextResponse.json(updated);
  } catch (error) {
    return NextResponse.json({ error: "Failed to update config" }, { status: 500 });
  }
}
export async function POST(request) {
  try {
    /* التحصين v2: نفس حد الكتابة على POST (MG بيتعامل معه كراوت منفصل مش delegating لـ PUT زي الكانونيكال) */
    var scBlocked2 = rateLimitRequest(request, { key: "site-config-w:ip:" + clientIp(request), limit: 10, message: "طلبات كتابة كتيرة أوي — استنى دقيقة" });
    if (scBlocked2) return scBlocked2;
    var admGate2 = await verifyAdminRequest();
    if (!admGate2) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    const { key, value } = await request.json();
    const created = await db.siteConfig.create({ data: { key, value } });
    return NextResponse.json(created);
  } catch (error) {
    return NextResponse.json({ error: "Failed to create config" }, { status: 500 });
  }
}

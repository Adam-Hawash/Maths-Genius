// @ts-nocheck
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { DEFAULT_PARENT_TEMPLATE } from "@/lib/parent-message";
import { verifyAdminRequest } from "@/lib/admin-session";
export const dynamic = "force-dynamic";
var KEY = "parent_msg_template";
export async function GET() {
  try {
    var admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ ok: false, error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    var row = await db.siteConfig.findUnique({ where: { key: KEY } });
    return NextResponse.json({ ok: true, template: row && row.value ? row.value : null, fallback: DEFAULT_PARENT_TEMPLATE });
  } catch (e) {
    return NextResponse.json({ ok: true, template: null, fallback: DEFAULT_PARENT_TEMPLATE });
  }
}
export async function POST(request) {
  try {
    var admGate2 = await verifyAdminRequest();
    if (!admGate2) {
      return NextResponse.json({ ok: false, error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    var body = await request.json();
    var template = String(body && body.template || "").trim();
    if (!template) {
      return NextResponse.json({ ok: false, error: "القالب فاضي" }, { status: 400 });
    }
    if (template.length > 6e3) template = template.slice(0, 6e3);
    await safeWrite(function() {
      return db.siteConfig.upsert({
        where: { key: KEY },
        update: { value: template, updatedAt: /* @__PURE__ */ new Date() },
        create: { key: KEY, value: template }
      });
    });
    return NextResponse.json({ ok: true, template });
  } catch (error) {
    console.error("parent-msg-template save error:", error);
    return NextResponse.json({ ok: false, error: error.message || "Server error" }, { status: 500 });
  }
}

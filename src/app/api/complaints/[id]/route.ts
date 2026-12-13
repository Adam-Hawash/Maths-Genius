// @ts-nocheck
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { notifyStudent } from "@/lib/notify";
import { insertDeviceMessage } from "@/lib/device-messages";
import { verifyAdminRequest } from "@/lib/admin-session";
export var maxDuration = 10;
function cleanText(v, max) {
  return String(v == null ? "" : v).trim().slice(0, max);
}
export async function PATCH(request, ctx) {
  try {
    var admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    var id = "";
    try {
      var p = ctx && ctx.params && typeof ctx.params.then === "function" ? await ctx.params : ctx.params;
      id = cleanText(p && p.id, 64);
    } catch (e) {
    }
    if (!id) return NextResponse.json({ error: "مفيش رقم شكوى" }, { status: 400 });
    var body = {};
    try {
      body = await request.json();
    } catch (e) {
    }
    var status = cleanText(body.status, 20);
    var reply = cleanText(body.reply, 2e3);
    if (status && status !== "new" && status !== "resolved") status = "";
    var sets = [];
    var vals = [];
    if (status) {
      sets.push("status = ?");
      vals.push(status);
    }
    if (body.reply !== void 0) {
      sets.push("reply = ?");
      vals.push(reply);
    }
    if (!sets.length) return NextResponse.json({ error: "مفيش تغييرات" }, { status: 400 });
    sets.push("reviewedAt = CURRENT_TIMESTAMP");
    sets.push("updatedAt = CURRENT_TIMESTAMP");
    vals.push(id);
    await safeWrite(function() {
      return db.$executeRawUnsafe("UPDATE Complaint SET " + sets.join(", ") + " WHERE id = ?", ...vals);
    });
    var rows = await db.$queryRawUnsafe("SELECT * FROM Complaint WHERE id = ? LIMIT 1", id) || [];
    if (!rows.length) return NextResponse.json({ error: "الشكوى مش موجودة" }, { status: 404 });
    try {
      var cid = String(rows[0].studentId || "");
      if (cid && (body.reply !== void 0 || status === "resolved")) {
        var nTitle = status === "resolved" ? "✅ المستر رد على شكواك — واتحلت" : "💬 المستر رد على شكواك";
        try {
          await notifyStudent(cid, "complaint_reply", nTitle, String(reply || "").slice(0, 240) || "افتح تاب الشكاوى وشوف الرد");
        } catch (nE2) {
        }
      }
    } catch (nErr) {
    }
    try {
      var devId = String(rows[0].deviceId || "").trim();
      if (status === "resolved" && devId.length >= 8) {
        var dTitle = "✅ المستر حلّ شكوى بتاعتك";
        var dBody = String(reply || "").trim() || "تم حل الشكوى اللي بعتّها — لو محتاج أي حاجة تانية ابعت شكوى جديدة.";
        await insertDeviceMessage(devId, dTitle, dBody, String(rows[0].phone || ""));
      }
    } catch (dErr) {
    }
    var deleted = false;
    if (status === "resolved") {
      try {
        await safeWrite(function() {
          return db.$executeRawUnsafe("DELETE FROM Complaint WHERE id = ?", id);
        });
        deleted = true;
      } catch (dErr) {
        console.error("[Complaints] حذف الشكوى المحلولة فشل:", dErr);
      }
    }
    return NextResponse.json({
      complaint: rows[0],
      deleted,
      message: deleted ? "تم حل الشكوى وتمسح من القايمة ✅" : "تم الحفظ ✅"
    });
  } catch (error) {
    console.error("[Complaints] PATCH error:", error);
    return NextResponse.json({ error: "حصلت مشكلة في السيرفر" }, { status: 500 });
  }
}
export async function DELETE(_request, ctx) {
  try {
    var admGate2 = await verifyAdminRequest();
    if (!admGate2) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    var p = ctx && ctx.params && typeof ctx.params.then === "function" ? await ctx.params : ctx.params;
    var id = String(p && p.id || "");
    if (!id) return NextResponse.json({ error: "مفيش رقم شكوى" }, { status: 400 });
    await db.$executeRawUnsafe("DELETE FROM Complaint WHERE id = ?", id);
    return NextResponse.json({ message: "تم حذف الشكوى" });
  } catch (error) {
    console.error("[Complaints] DELETE error:", error);
    return NextResponse.json({ error: "حصلت مشكلة في السيرفر" }, { status: 500 });
  }
}

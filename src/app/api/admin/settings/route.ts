// @ts-nocheck
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";
import bcrypt from "bcryptjs";
export async function GET() {
  var adminId = await verifyAdminRequest();
  if (!adminId) {
    return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
  }
  try {
    var admin = await db.admin.findFirst();
    if (!admin) {
      return NextResponse.json({ error: "الحساب غير موجود" }, { status: 404 });
    }
    var safe = { id: admin.id, email: admin.email, name: admin.name, createdAt: admin.createdAt, updatedAt: admin.updatedAt };
    return NextResponse.json({ admin: safe });
  } catch (error) {
    console.error("Admin settings fetch error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
export async function PUT(request) {
  var sessAdmin = await verifyAdminRequest();
  if (!sessAdmin) {
    return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
  }
  try {
    var body = await request.json();
    var oldPassword = body.oldPassword;
    var newEmail = body.newEmail;
    var newPassword = body.newPassword;
    if (!oldPassword || !oldPassword.trim()) {
      return NextResponse.json({ error: "يجب إدخال كلمة المرور الحالية" }, { status: 400 });
    }
    var admin = await db.admin.findFirst();
    if (!admin) {
      return NextResponse.json({ error: "الحساب غير موجود" }, { status: 404 });
    }
    /* التحصين v3: مقارنة كلمة المرور الحالية bcrypt-aware — المخزن
       مشفر (بعد أي دخول ناجح) بيتقارن بـ bcrypt، ولو نص قديم بيتقارن
       مطبّع. وكلمة المرور الجديدة بتتخزن متشفرة دايمًا */
    var storedAdminPw = String(admin.password || "");
    var oldOk = false;
    if (/^\$2[aby]\$/.test(storedAdminPw)) {
      oldOk = bcrypt.compareSync(String(oldPassword).trim(), storedAdminPw);
    } else {
      oldOk = String(oldPassword).trim() === storedAdminPw.trim();
    }
    if (!oldOk) {
      return NextResponse.json({ error: "كلمة المرور الحالية غلط" }, { status: 401 });
    }
    var updateData = {};
    var changesMade = false;
    if (newEmail && newEmail.trim() && newEmail.trim() !== admin.email) {
      updateData.email = newEmail.trim();
      changesMade = true;
    }
    if (newPassword !== void 0 && newPassword !== null && String(newPassword).trim() !== "") {
      var trimmedPass = String(newPassword).trim();
      if (trimmedPass.length < 6) {
        return NextResponse.json({ error: "كلمة المرور الجديدة لازم 6 حروف على الأقل" }, { status: 400 });
      }
      updateData.password = bcrypt.hashSync(trimmedPass, 10);
      changesMade = true;
    }
    if (!changesMade) {
      return NextResponse.json({ error: "مفيش حاجة تتغير" }, { status: 400 });
    }
    updateData.updatedAt = /* @__PURE__ */ new Date();
    var updated = await safeWrite(function() {
      return db.admin.update({
        where: { id: admin.id },
        data: updateData
      });
    });
    var safe = { id: updated.id, email: updated.email, name: updated.name, createdAt: updated.createdAt, updatedAt: updated.updatedAt };
    return NextResponse.json({ message: "تم تحديث الإعدادات بنجاح", admin: safe });
  } catch (error) {
    console.error("Admin settings update error:", error);
    return NextResponse.json({ error: "Server error", detail: error.message }, { status: 500 });
  }
}

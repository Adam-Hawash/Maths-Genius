import { NextResponse } from "next/server";
import { notifyStudent } from "@/lib/notify";
import { notifyParentsOfPayment } from "@/lib/parent-notify";
import { db } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";
export async function PUT(request, { params }) {
  var id = (await params).id;
  try {
    var admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    var body = await request.json();
    var status = body.status || "";
    var adminNotes = body.adminNotes || "";
    var adminId = body.adminId || "admin";
    if (!status || !["approved", "rejected"].includes(status)) {
      return NextResponse.json({ error: "Invalid status. Use approved or rejected" }, { status: 400 });
    }
    var payment = await db.payment.findUnique({ where: { id } });
    if (!payment) return NextResponse.json({ error: "Payment not found" }, { status: 404 });
    if (payment.status !== "pending") {
      return NextResponse.json({ error: "تم مراجعة هذا الدفع بالفعل" }, { status: 400 });
    }
    var updated = await db.payment.update({
      where: { id },
      data: {
        status,
        reviewedAt: /* @__PURE__ */ new Date(),
        reviewedBy: adminId,
        note: adminNotes ? payment.note ? payment.note + " | رفض: " + adminNotes : adminNotes : payment.note
      }
    });
    if (status === "approved" && payment.videoId) {
      try {
        var paidVideo = await db.video.findUnique({ where: { id: payment.videoId } });
        var accessTargets = [{ id: payment.videoId }];
        if (paidVideo && paidVideo.groupKey) {
          var groupParts = await db.video.findMany({ where: { groupKey: paidVideo.groupKey, grade: paidVideo.grade }, select: { id: true } });
          if (groupParts && groupParts.length > 0) accessTargets = groupParts;
        }
        for (var ti = 0; ti < accessTargets.length; ti++) {
          await db.videoAccess.upsert({
            where: {
              videoId_studentId: {
                videoId: accessTargets[ti].id,
                studentId: payment.studentId
              }
            },
            create: {
              videoId: accessTargets[ti].id,
              studentId: payment.studentId,
              grantedBy: adminId
            },
            update: {}
          });
        }
      } catch (err) {
        console.error("Error granting video access:", err);
      }
      try {
        await db.studentActivity.create({
          data: {
            studentId: payment.studentId,
            action: "payment_approved",
            details: "تم قبول الدفع (" + payment.amount + " جنيه) - تم فتح الفيديو: " + payment.videoTitle
          }
        });
      } catch (e) {
      }
    }
    if (status === "rejected") {
      try {
        await db.studentActivity.create({
          data: {
            studentId: payment.studentId,
            action: "payment_rejected",
            details: "تم رفض الدفع (" + payment.amount + " جنيه) عن طريق " + payment.method
          }
        });
      } catch (e) {
      }
    }
    try {
      const amount = String(payment.amount || "");
      const method = String(payment.method || "");
      if (status === "approved") {
        await notifyStudent(payment.studentId, "payment", "✅ الدفع بتاعك اتقبل — " + amount + " جنيه", "تم قبول دفعك بمبلغ " + amount + " جنيه" + (method ? " عن طريق " + method : "") + " — المحتوى المدفوع بقى متاح لحسابك. تحيا المنصة 💪");
      } else {
        await notifyStudent(payment.studentId, "payment", "❌ الدفع اترفض — " + amount + " جنيه", "مراجعة الدفع بمبلغ " + amount + " جنيه اترفضت — كلم المستر لو حابب تراجع معاه.");
      }
      await notifyParentsOfPayment({ studentId: payment.studentId, approved: status === "approved", amount, method });
    } catch (nE) {
    }
    return NextResponse.json({ payment: updated });
  } catch (error) {
    console.error("Payment update error:", error);
    return NextResponse.json({ error: "Failed to update payment" }, { status: 500 });
  }
}
export async function DELETE(request, { params }) {
  var id = (await params).id;
  try {
    var admGate2 = await verifyAdminRequest();
    if (!admGate2) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    await db.payment.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Payment delete error:", error);
    return NextResponse.json({ error: "Failed to delete payment" }, { status: 500 });
  }
}

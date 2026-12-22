// @ts-nocheck
import { NextResponse } from "next/server";
import { storeGrade } from "@/lib/grade-names";
import { db } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";
import { storePassword, hashPassword } from "@/lib/student-auth";
import { adminPasswordOut, encPw } from "@/lib/password-vault";
export async function GET(_request, { params }) {
  try {
    const admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    const { id } = await params;
    const student = await db.student.findUnique({
      where: { id },
      include: {
        _count: { select: { activities: true } },
        activities: {
          where: { action: "watched_video" },
          select: { details: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 50
        }
      }
    });
    if (!student) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }
    /* (و156 خزنة كلمات السر) تفاصيل الطالب في اللوحة — كلمة السر بتتعرض
       مفكوكة سيرفريًا بعد تأكيد جلسة الأدمن، والعمود المشفّر مش بيطلع */
    var pwOutDetail = await adminPasswordOut(student);
    var studentDetail = { ...student, password: pwOutDetail.password, passwordIsHashed: pwOutDetail.passwordIsHashed };
    delete studentDetail.passwordEnc;
    return NextResponse.json({ student: studentDetail });
  } catch (error) {
    console.error("Student detail error:", error);
    return NextResponse.json({ error: "Failed to fetch student" }, { status: 500 });
  }
}
export async function PUT(request, { params }) {
  try {
    const admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    const { id } = await params;
    const body = await request.json();
    const { name, phone, grade, status, isPaidAccess } = body;
    const existing = await db.student.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }
    const updateData = {};
    if (name) updateData.name = name;
    if (phone) updateData.phone = phone;
    if (grade) updateData.grade = storeGrade(grade);
    if (status) updateData.status = status;
    if (typeof isPaidAccess === "boolean") updateData.isPaidAccess = isPaidAccess;
    if (typeof body.allowAllDevices === "boolean") updateData.allowAllDevices = body.allowAllDevices;
    if (body.resetDevice === true) {
      updateData.deviceId = "";
      updateData.deviceFp = "";
      updateData.deviceTraits = "";
      updateData.creationDeviceId = "";
      updateData.creationDeviceFp = "";
    }
    if (typeof body.bindDevice === "string" && body.bindDevice) {
      updateData.deviceId = body.bindDevice;
      updateData.creationDeviceId = body.bindDevice;
      if (typeof body.bindDeviceFp === "string" && body.bindDeviceFp) {
        updateData.deviceFp = body.bindDeviceFp;
        updateData.creationDeviceFp = body.bindDeviceFp;
      }
      if (typeof body.bindDeviceTraits === "string" && body.bindDeviceTraits.length <= 4e3) {
        updateData.deviceTraits = body.bindDeviceTraits;
      }
      if (typeof body.bindDeviceType === "string" && ["mobile", "tablet", "computer"].indexOf(body.bindDeviceType) !== -1) {
        updateData.deviceType = body.bindDeviceType;
      }
      if (existing.allowAllDevices === true) updateData.allowAllDevices = false;
    }
    const student = await db.student.update({
      where: { id },
      data: updateData
    });
    /* (و156 خزنة كلمات السر) المستر يقدر يظبط كلمة سر الطالب من اللوحة —
       بتتخزن حاش bcrypt للمقارنة + نسخة AES للعرض زي ما كتبها بالظبط */
    if (typeof body.password === "string" && body.password.trim()) {
      try {
        await db.student.update({
          where: { id },
          data: { password: hashPassword(body.password), passwordEnc: await encPw(storePassword(body.password)) }
        });
      } catch (ePwUp) {
      }
    }
    if (status && status !== existing.status) {
      await db.studentActivity.create({
        data: { studentId: id, action: "status_changed_to_" + status, details: "Status changed from " + existing.status + " to " + status }
      });
    }
    if (updateData.creationDeviceId && updateData.creationDeviceId !== existing.creationDeviceId) {
      try {
        await db.studentActivity.create({
          data: { studentId: id, action: "device_manual_bind", details: "المستر ربط الحساب يدويًا بجهاز جديد من لوحة التحكم — الجهاز ده بقى جهاز الحساب" }
        });
      } catch (e) {
      }
    } else if (body.resetDevice === true) {
      try {
        await db.studentActivity.create({
          data: { studentId: id, action: "device_unlinked", details: "المستر فك ربط الجهاز — أول جهاز يسجل دخول بعد كده هيبقى هو جهاز الحساب" }
        });
      } catch (e) {
      }
    }
    return NextResponse.json({ message: "Student updated", student });
  } catch (error) {
    console.error("Student update error:", error);
    return NextResponse.json({ error: "Failed to update student" }, { status: 500 });
  }
}
export async function DELETE(_request, { params }) {
  try {
    const admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    const { id } = await params;
    const existing = await db.student.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }
    var studentTables = [
      "StudentActivity",
      "ExamResult",
      "HomeworkResult",
      "VideoProgress",
      "VideoAccess",
      "Payment",
      "Notification",
      "Discussion",
      "Complaint",
      "ChallengeEntry",
      "ChallengeAttempt",
      "FlashcardScore",
      "BattlePlayer"
    ];
    for (var ti = 0; ti < studentTables.length; ti++) {
      try {
        await db.$executeRawUnsafe("DELETE FROM " + studentTables[ti] + " WHERE studentId = ?", id);
      } catch (e) {
        console.error("Cascade cleanup on student delete (" + studentTables[ti] + "):", e);
      }
    }
    try {
      await db.$executeRawUnsafe("DELETE FROM PlayTicket WHERE studentId = ?", id);
    } catch (e) {
      console.error("Cascade cleanup on student delete (PlayTicket):", e);
    }
    var parentIds = [];
    try {
      var pRows = await db.$queryRawUnsafe("SELECT id FROM Parent WHERE studentId = ?", id);
      parentIds = (pRows || []).map(function(r) {
        return String(r.id);
      }).filter(Boolean);
    } catch (e) {
      console.error("Cascade cleanup on student delete (Parent lookup):", e);
    }
    try {
      if (parentIds.length > 0) {
        var ph = parentIds.map(function() {
          return "?";
        }).join(",");
        await db.$executeRawUnsafe.apply(db, ["DELETE FROM ParentStudent WHERE studentId = ? OR parentId IN (" + ph + ")", id].concat(parentIds));
      } else {
        await db.$executeRawUnsafe("DELETE FROM ParentStudent WHERE studentId = ?", id);
      }
    } catch (e) {
      console.error("Cascade cleanup on student delete (ParentStudent):", e);
    }
    try {
      await db.$executeRawUnsafe("DELETE FROM Parent WHERE studentId = ?", id);
    } catch (e) {
      console.error("Cascade cleanup on student delete (Parent):", e);
    }
    await db.student.delete({ where: { id } });
    return NextResponse.json({ message: "Student deleted" });
  } catch (error) {
    console.error("Student delete error:", error);
    return NextResponse.json({ error: "Failed to delete student" }, { status: 500 });
  }
}

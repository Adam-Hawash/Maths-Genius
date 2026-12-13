// @ts-nocheck
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";
export const dynamic = "force-dynamic";
export async function GET(request) {
  try {
    var adminId = await verifyAdminRequest();
    if (!adminId) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    var students = await db.student.findMany({
      orderBy: { createdAt: "desc" }
    });
    var safeStudents = students.map(function(s) {
      var c = Object.assign({}, s);
      delete c.password;
      delete c.deviceId;
      delete c.deviceFp;
      delete c.deviceTraits;
      delete c.creationDeviceId;
      delete c.creationDeviceFp;
      return c;
    });
    return NextResponse.json(safeStudents);
  } catch (error) {
    return NextResponse.json({ error: "Failed to fetch users" }, { status: 500 });
  }
}

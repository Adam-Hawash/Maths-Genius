// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyAdminRequest } from '@/lib/admin-session'

export const dynamic = 'force-dynamic'

/* ============================================================
   (وN8-مج) إقفال الثغرة الكبرى — كان الراوت ده بيرجّع كل الطلاب
   بأسمائهم وتليفوناتهم وكلمات السر نص صريح لأي حد في العالم من غير
   أي تسجيل دخول — ده بالحرف اللي الواد عمله من أدوات المطوّر:
   fetch('/api/users') → كل بيانات الطلاب.
   دلوقتي: للأدمن المسجل الدخول فقط (جلسة موقعة كوكي HttpOnly)
   + الرد متصفّى من كلمات السر ومكوّنات البصمة أصلًا.
   ============================================================ */
export async function GET(request: NextRequest) {
  try {
    var adminId = await verifyAdminRequest()
    if (!adminId) {
      return NextResponse.json({ error: 'غير مصرح — تسجيل دخول الأدمن مطلوب' }, { status: 401 })
    }
    var students = await db.student.findMany({
      orderBy: { createdAt: 'desc' },
    })
    var safeStudents = students.map(function (s: any) {
      var c = Object.assign({}, s)
      delete c.password
      delete c.deviceId
      delete c.deviceFp
      delete c.deviceTraits
      delete c.creationDeviceId
      delete c.creationDeviceFp
      return c
    })
    return NextResponse.json(safeStudents)
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch users' }, { status: 500 })
  }
}

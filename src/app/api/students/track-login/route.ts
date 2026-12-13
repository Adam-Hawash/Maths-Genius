
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { pruneStudentActivity } from '@/lib/auto-clean'
import { verifyAdminRequest } from '@/lib/admin-session'

export async function POST(request: NextRequest) {
  try {
    /* (وN8-مج) للأدمن المسجل فقط — كان الراوت ده مفتوح لأي حد */
    const admGate = await verifyAdminRequest()
    if (!admGate) {
      return NextResponse.json({ error: 'غير مصرح — تسجيل دخول الأدمن مطلوب' }, { status: 401 })
    }
    const body = await request.json()
    const { studentId } = body

    if (!studentId) {
      return NextResponse.json({ error: 'studentId required' }, { status: 400 })
    }

    const student = await db.student.update({
      where: { id: studentId },
      data: {
        loginCount: { increment: 1 },
        lastLogin: new Date(),
      },
    })

    await db.studentActivity.create({
      data: { studentId, action: 'login', details: `Login #${student.loginCount}` },
    })

    /* (2026-و86) التنظيف التلقائي: النشاط النهارده بس (كل يوم بيومه) + حد 20/طالب */
    try { await pruneStudentActivity() } catch (e) {}

    /* (وN8-مج) الرد مبقيه رسالة بس — ممنوع نرجّع صف الطالب كله لأنه
       بيتضمن password وبصمات الجهاز (كان أي حد بـ studentId يجيب الباسورد) */
    return NextResponse.json({ message: 'Login tracked' })
  } catch (error) {
    console.error('Track login error:', error)
    return NextResponse.json({ error: 'Failed to track login' }, { status: 500 })
  }
}

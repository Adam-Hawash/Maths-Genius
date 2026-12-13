
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
/* (و46) إشعار الطلاب — طلب المستر: «في المجتمع لو حد بعت رسالة يجي له إشعار» */
import { notifyStudents } from '@/lib/notify'
/* (S-4a — توحيد الصفوف) المرجع الموحد: قراءة = gradeWhere، كتابة = storeGrade */
import { gradeWhere, storeGrade } from '@/lib/grade-names'
import { verifyAdminRequest } from '@/lib/admin-session'

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const grade = searchParams.get('grade')
    const studentId = searchParams.get('studentId')
    const keyword = searchParams.get('keyword')
    const page = parseInt(searchParams.get('page') || '1')
    const pageSize = parseInt(searchParams.get('pageSize') || '20')

    const where: Record<string, unknown> = {}
    /* (S-4a — توحيد الصفوف) كل صيغ نفس الصف مع بعض */
    if (grade) where.grade = gradeWhere(grade)
    if (studentId) where.studentId = studentId
    if (keyword) {
      where.OR = [
        { content: { contains: keyword } },
        { studentName: { contains: keyword } },
      ]
    }

    const [discussions, total] = await Promise.all([
      db.discussion.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      db.discussion.count({ where }),
    ])

    return NextResponse.json({
      discussions,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    })
  } catch (error) {
    console.error('Discussions fetch error:', error)
    return NextResponse.json({ error: 'Failed to fetch discussions' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { studentId, studentName, grade, content, isAdminReply } = body

    /* (وN8-مج) رد المستر في المجتمع (isAdminReply) بيبعت إشعار لكل طلبة الصف —
       ده فعل أدمن مضمون بجلسة الأدمن. رسالة الطالب العادية بتفضل مفتوحة */
    if (isAdminReply) {
      var admGateReply = await verifyAdminRequest()
      if (!admGateReply) {
        return NextResponse.json({ error: 'غير مصرح — تسجيل دخول الأدمن مطلوب' }, { status: 401 })
      }
    }

    if (!grade || !content) {
      return NextResponse.json({ error: 'grade and content are required' }, { status: 400 })
    }

    const discussion = await db.discussion.create({
      data: {
        studentId: studentId || 'admin',
        studentName: studentName || 'Mr.Wael Khodair',
        /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد الكامل */
        grade: storeGrade(grade),
        content,
        isAdminReply: isAdminReply || false,
      },
    })

    /* (و46) رد المستر في المجتمع → إشعار جرس لكل طلاب الصف ده
       (insert متسامح — أي فشل ما يبوّظش إرسال الرسالة) */
    if (isAdminReply) {
      try {
        await notifyStudents({
          grade: storeGrade(String(grade || '')),
          type: 'community',
          title: '💬 المستر ردّ في المجتمع',
          body: String(content || '').slice(0, 200),
        })
      } catch (nE) { /* صامت */ }
    }

    return NextResponse.json({ message: 'Discussion created', discussion }, { status: 201 })
  } catch (error) {
    console.error('Discussion create error:', error)
    return NextResponse.json({ error: 'Failed to create discussion' }, { status: 500 })
  }
}

/* (و62) تحكم المستر في رسايل المجتمع — «اقدر اعدل في الرسايل، اي مثلا
   حد باعت رسالة وحشة فانا ممكن اقدر امسحها، اقدر اعدل في الرسايل بتاعة
   الناس وامسحها من صفحة الادمن» */
export async function PATCH(request: NextRequest) {
  try {
    /* (وN8-مج) تعديل رسايل المجتمع — تحكم المستر (و62) — للأدمن المسجل فقط */
    var admGate = await verifyAdminRequest()
    if (!admGate) {
      return NextResponse.json({ error: 'غير مصرح — تسجيل دخول الأدمن مطلوب' }, { status: 401 })
    }
    const body = await request.json()
    const { id, content } = body
    if (!id || !content || !String(content).trim()) {
      return NextResponse.json({ error: 'id and content are required' }, { status: 400 })
    }
    const existing = await db.discussion.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: 'Discussion not found' }, { status: 404 })
    const discussion = await db.discussion.update({
      where: { id },
      data: { content: String(content).trim() },
    })
    return NextResponse.json({ message: 'Discussion updated', discussion })
  } catch (error) {
    console.error('Discussion update error:', error)
    return NextResponse.json({ error: 'Failed to update discussion' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  try {
    /* (وN8-مج) مسح رسايل المجتمع — تحكم المستر (و62) — للأدمن المسجل فقط */
    var admGate2 = await verifyAdminRequest()
    if (!admGate2) {
      return NextResponse.json({ error: 'غير مصرح — تسجيل دخول الأدمن مطلوب' }, { status: 401 })
    }
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })
    const existing = await db.discussion.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: 'Discussion not found' }, { status: 404 })
    await db.discussion.delete({ where: { id } })
    return NextResponse.json({ message: 'Discussion deleted' })
  } catch (error) {
    console.error('Discussion delete error:', error)
    return NextResponse.json({ error: 'Failed to delete discussion' }, { status: 500 })
  }
}

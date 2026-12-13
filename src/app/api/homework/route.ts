import { NextRequest, NextResponse, after } from 'next/server'
import { db, safeWrite } from '@/lib/db'
import { notifyStudents } from '@/lib/notify'
import { notifyParentsOfNewContent } from '@/lib/parent-notify'
import { notifyParentsOfAssignment } from '@/lib/parent-notify'
import { isAdmin } from '@/lib/video-guard-server'
/* (2026-و55) إخفاء إجابات الـ AI في الجداول عن الطالب — تنظيف سيرفري */
import { questionsJsonForStudent } from '@/lib/table-sanitize'

/* (25-ب1) جدولة الظهور للواجبات — defensive ALTER بنفس نمط المشروع
   (ممنوع db:push — كل قاعدة بيانات بتترقّى تلقائيًا هنا) */
/* (2026-و29) كاش على مستوى الموديول: كل ALTER = نداء شبكة لقاعدة البيانات — تنفيذها في كل ريكوست كان بيدفع نداءات ضاية في كل تحميل (من أكبر أسباب بطء المنصة) — دلوقتي مرة واحدة لكل instance */
var _hwColsReady: Promise<void> | null = null
async function ensureHomeworkFeatureColumns() {
  if (!_hwColsReady) {
    _hwColsReady = (async function () {
  try { await db.$executeRawUnsafe('ALTER TABLE Homework ADD COLUMN scheduledAt DATETIME') } catch (e) {}
  /* (2026-و26) استهداف الطلاب — نفس نمط الفيديوهات (VideoSchedule.studentIds) */
  try { await db.$executeRawUnsafe("ALTER TABLE Homework ADD COLUMN targetStudentIds TEXT DEFAULT ''") } catch (e) {}
  /* (2026-و29) استهداف المجموعات — نفس النمط */
  try { await db.$executeRawUnsafe("ALTER TABLE Homework ADD COLUMN targetGroupIds TEXT DEFAULT ''") } catch (e) {}
})()
  }
  await _hwColsReady
}

/* (2026-و26) قراءة قايمة الاستهداف من صف */
function parseTargetIds(raw: unknown): string[] {
  try { var p = JSON.parse(String(raw || '[]')); return Array.isArray(p) ? p : [] } catch (e) { return [] }
}

// Normalize grade names so old and new naming conventions match
// e.g. "الصف الثالث الاعدادي" == "تالتة إعدادي" == "الصف الثالث الإعدادي"
/* (S-4a — توحيد الصفوف) المرجع الموحد بدل النسخة المحلية المكسورة —
   النسخة المحلية القديمة كانت بتقص «الخامسة الابتدائي» لـ«الخامس» */
import { gradeVariants, storeGrade } from '@/lib/grade-names'

export async function GET(request: NextRequest) {
  try {
    await ensureHomeworkFeatureColumns()
    const { searchParams } = new URL(request.url)
    const grade = searchParams.get('grade')
    const keyword = searchParams.get('keyword')
    const page = parseInt(searchParams.get('page') || '1')
    const pageSize = parseInt(searchParams.get('pageSize') || '20')
    // (25-ب1) تمييز الأدمن بنفس النمط الموجود في المشروع (adminId + isAdmin
    // زي /api/videos بالظبط) — الأدمن بس اللي يشوف العناصر المجدولة
    const adminId = searchParams.get('adminId')
    const admin = await isAdmin(adminId)
    /* (2026-و26) طالب محدد؟ (للفلترة حسب الاستهداف) */
    const studentId = searchParams.get('studentId') || ''

    const where: Record<string, unknown> = {}
    if (grade) {
      /* (2026-ص3) مطابقة تساوي حرفية لكل صيغ نفس الصف — مفيش contains بأول
         كلمة: كانت بتخلّي «تالتة إعدادي» تلحق «تالتة بكالوريا» والعكس */
      where.OR = [
        { grade: { in: gradeVariants(grade) } },
      ]
    }
    if (keyword) {
      where.OR = where.OR ? [...(where.OR as unknown[]), { title: { contains: keyword } }] : [{ title: { contains: keyword } }]
    }
    /* (25-ب1) جدولة الظهور: أي واجب موعده في المستقبل **متنزلش**
       لأي طلب مش من أدمن (الطالب/الزائر) — هو بس اللي يشوفه (ببادج مجدول).
       الفلتر الافتراضي = أمان: لو مفيش إثبات أدمن الرد نضيف. */
    if (!admin) {
      where.AND = [{ OR: [{ scheduledAt: null }, { scheduledAt: { lte: new Date() } }] }]
    }

    const [homework, total] = await Promise.all([
      db.homework.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      db.homework.count({ where }),
    ])

    /* (2026-و26) استهداف الطلاب (نفس نمط الفيديوهات): الواجب الموجه
       لطلاب محددين مش بيوصل غير للي اسمه في القايمة — فلترة على السيرفر */
    let visibleHw = homework as unknown as any[]
    if (!admin) {
      /* (2026-و29) مجموعة الطالب — نداء واحد رخيص */
      var studentGroupHw = ''
      if (studentId) {
        try {
          var sgRowsHw = await db.$queryRawUnsafe('SELECT groupId FROM Student WHERE id = ? LIMIT 1', studentId) as any[]
          if (sgRowsHw && sgRowsHw.length > 0) studentGroupHw = String(sgRowsHw[0].groupId || '')
        } catch (sgErr) {}
      }
      visibleHw = visibleHw.filter(function (h) {
        var t = parseTargetIds(h && (h as any).targetStudentIds)
        var g = parseTargetIds(h && (h as any).targetGroupIds)
        /* (2026-و29) من غير استهداف = الكل — استهداف طلاب أو مجموعات =
           اسمه في الطلاب أو مجموعته في المجموعات */
        if (t.length === 0 && g.length === 0) return true
        var byStudent = !!studentId && t.indexOf(studentId) !== -1
        var byGroup = !!studentGroupHw && g.indexOf(studentGroupHw) !== -1
        return byStudent || byGroup
      })
    }

    /* (25-ب1) للأدمن بس: بادج «مجدول» — العناصر اللي موعدها في المستقبل
       بترجع مع flag scheduled: true عشان اللوحة تعرضها بوضوح */
    const outHomework = admin
      ? visibleHw.map(function (h: any) {
          var isScheduled = h && h.scheduledAt ? new Date(h.scheduledAt).getTime() > Date.now() : false
          return { ...h, scheduled: isScheduled }
        })
      : /* (2026-و55) للطالب: الجداول اللي الـ AI مجاوبها كله بتتفضى —
           الطالب هو اللي يكتب فيها، والقيم الأصلية بتفضل في الداتابيز للإدمن */
        visibleHw.map(function (h: any) {
          if (!h || typeof h.questions !== 'string' || h.questions.indexOf('table') === -1) return h
          try {
            return Object.assign({}, h, { questions: questionsJsonForStudent(h.questions) as string })
          } catch (e) {
            return h
          }
        })

    return NextResponse.json({ homework: outHomework, total, page, pageSize, totalPages: Math.ceil(total / pageSize) })
  } catch (error: any) {
    console.error('Homework fetch error:', error)
    return NextResponse.json({ error: 'Server error: ' + (error.message || String(error)) }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    await ensureHomeworkFeatureColumns()
    const body = await request.json()
    const { title, content, grade, filePath, fileType, answerKeyPath, answerKeyType, thumbnail, questions, scheduledAt, targetStudentIds, targetGroupIds } = body

    /* (وN8-مج) إضافة واجب للأدمن المسجل فقط — كان مفتوح لأي حد على
       الإنترنت يضيف واجبات ويعبّي أسئلة واجابات من أدوات المطوّر */
    var hwAdmin = await isAdmin(body.adminId)
    if (!hwAdmin) {
      return NextResponse.json({ error: 'غير مصرح — تسجيل دخول الأدمن مطلوب' }, { status: 401 })
    }

    if (!title || !grade) {
      return NextResponse.json({ error: 'Title and grade are required' }, { status: 400 })
    }

    /* (25-ب1) موعد ظهور الواجب للطلاب (اختياري) — null/فاضي = يظهر فورًا */
    var scheduledDate: Date | null = null
    if (scheduledAt) {
      try {
        var d = new Date(String(scheduledAt))
        if (!isNaN(d.getTime())) scheduledDate = d
      } catch (e) {}
    }

    /* (2026-و26) استهداف الطلاب: array ids → JSON string (فاضي = الكل) */
    var targetIds = '[]'
    if (targetStudentIds !== undefined && targetStudentIds !== null) {
      var tArr: unknown[] = []
      if (Array.isArray(targetStudentIds)) tArr = targetStudentIds
      else { try { var tp = JSON.parse(String(targetStudentIds)); if (Array.isArray(tp)) tArr = tp } catch (e) {} }
      var tClean = tArr.map(function (x) { return String(x == null ? '' : x).trim() }).filter(Boolean)
      tClean = tClean.filter(function (x: string, i: number) { return tClean.indexOf(x) === i })
      targetIds = JSON.stringify(tClean)
    }

    /* (2026-و29) استهداف المجموعات — نفس التطبيع بالظبط */
    var targetGids = '[]'
    if (targetGroupIds !== undefined && targetGroupIds !== null) {
      var gArr: unknown[] = []
      if (Array.isArray(targetGroupIds)) gArr = targetGroupIds
      else { try { var gp2 = JSON.parse(String(targetGroupIds)); if (Array.isArray(gp2)) gArr = gp2 } catch (e) {} }
      var gClean = gArr.map(function (x) { return String(x == null ? '' : x).trim() }).filter(Boolean)
      gClean = gClean.filter(function (x: string, i: number) { return gClean.indexOf(x) === i })
      targetGids = JSON.stringify(gClean)
    }

    const homework = await safeWrite(function () {
      return db.homework.create({
        data: { title, content: content || '', /* (S-4a — توحيد الصفوف) الكتابة دايمًا بالاسم المعتمد الكامل */ grade: storeGrade(grade), filePath: filePath || '', fileType: fileType || '', thumbnail: thumbnail || '', answerKeyPath: answerKeyPath || '', answerKeyType: answerKeyType || '', questions: questions || '', scheduledAt: scheduledDate, targetStudentIds: targetIds, targetGroupIds: targetGids },
      })
    })

    /* (ر21) واجب مجدول في المستقبل = صفر إشعارات لحظة الإنشاء — طلب المستر
       (رفع الملازم بجدولة أسبوعية): كل الواجبات بتتضاف مرة واحدة، فلو الإشعار
       اتولد فورًا لكل واجب مستقبلي كان كل الطلاب هياخدوا عشرات إشعارات «واجب
       جديد» اليوم عن واجبات مش ظاهرة لهم أصلًا. الواجب المجدول بيظهر في تاب
       الواجبات في ميعاده والطالب يشوف بادج الجديد من الجرس طبيعي — والإشعار
       الفوري موجود زي ما هو للواجب الفوري أو المجدول في الماضي */
    var scheduledFuture = !!(scheduledDate && scheduledDate.getTime() > Date.now() + 60000)
    /* (و44) إشعار للطلاب المستهدفين: واجب جديد */
    var assignIds: string[] = []
    try {
      var nIds: string[] = []
      try { var tp = JSON.parse(targetIds); if (Array.isArray(tp)) nIds = tp.filter(Boolean) } catch (e) {}
      assignIds = nIds.slice()
      if (!scheduledFuture) {
        /* (و45) await — الإشعار بيتكتب قبل الرد */
        try { await notifyStudents({ studentIds: nIds, grade: storeGrade(String(grade || '')), type: 'homework', title: '📚 واجب جديد: ' + String(title), body: 'دخل من تاب الواجبات وسلّمه قبل ميعاده' }) } catch (nE) {}
        /* (2026-محتوى) إشعار ولي الأمر بالواجب الجديد — زي منصة مستر شريف */
        try { await notifyParentsOfNewContent({ studentIds: nIds, grade: String(grade || ''), kind: 'homework', title: String(title), body: 'اتبعت واجب جديد — تابع مع ابني/بنتي من شاشة ولي الأمر' }) } catch (npE) {}
      }
    } catch (nE) {}

    /* (Z-30) إشعار أولياء الأمور بالإسناد الجديد — طلب المستر: «يجي رسالة
       لولي الأمر إن ابنه عليه واجب» — fire-and-forget جوه after() عشان
       الرد ما يستنيش. لو مفيش استهداف محدد → طلاب الصف المستهدف كلهم */
    var hwGrade = String(grade || '')
    var hwTitle = String(title || '')
    if (!scheduledFuture) after(async function () {
      try {
        var ids = assignIds.slice()
        if (!ids.length && hwGrade) {
          try {
            var gRows: any = await db.$queryRawUnsafe("SELECT id FROM Student WHERE status IN ('approved','paid') AND grade = ?", hwGrade)
            ids = (gRows || []).map(function (r: any) { return String(r.id) })
          } catch (eG) {}
        }
        for (var pi = 0; pi < ids.length; pi++) {
          await notifyParentsOfAssignment({ studentId: ids[pi], kind: 'homework', title: hwTitle })
        }
      } catch (eA) { console.error('[homework] parent assignment notify failed (ignored):', eA) }
    })

    return NextResponse.json({ message: 'Homework added', homework }, { status: 201 })
  } catch (error: any) {
    console.error('Homework create error:', error)
    return NextResponse.json({ error: 'Server error: ' + (error.message || String(error)) }, { status: 500 })
  }
}

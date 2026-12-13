// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyAdminRequest } from '@/lib/admin-session'

/* (وN8-مج) مفاتيح سرية في SiteConfig ممنوع تطلع من قراية الكونفج العامة —
   'admin_session_secret' هو سر توقيع جلسات الأدمن (لو طُلع اتزوّرت الجلسات)
   و'msg_channel' فيها مفاتيح بوابات SMS/واتساب. قراية الكونفج لازم تفضل
   مفتوحة (الواجهة العامة والحارس بتقرأ منها) بس من غير الصفوف السرية */
var SECRET_CONFIG_KEYS = ['admin_session_secret', 'msg_channel']

export async function GET() {
  try {
    var configs = await db.siteConfig.findMany({ orderBy: { updatedAt: 'desc' } })
    var safe = configs.filter(function (c: any) { return SECRET_CONFIG_KEYS.indexOf(String(c.key || '')) === -1 })
    return NextResponse.json(safe)
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch configs' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    /* (وN8-مج) للأدمن المسجل فقط — كان الراوت ده مفتوح لأي حد */
    var admGate = await verifyAdminRequest()
    if (!admGate) {
      return NextResponse.json({ error: 'غير مصرح — تسجيل دخول الأدمن مطلوب' }, { status: 401 })
    }
    const { key, value } = await request.json()
    const updated = await db.siteConfig.upsert({
      where: { key },
      update: { value, updatedAt: new Date() },
      create: { key, value },
    })
    return NextResponse.json(updated)
  } catch (error) {
    return NextResponse.json({ error: 'Failed to update config' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    /* (وN8-مج) للأدمن المسجل فقط — كان الراوت ده مفتوح لأي حد */
    var admGate2 = await verifyAdminRequest()
    if (!admGate2) {
      return NextResponse.json({ error: 'غير مصرح — تسجيل دخول الأدمن مطلوب' }, { status: 401 })
    }
    const { key, value } = await request.json()
    const created = await db.siteConfig.create({ data: { key, value } })
    return NextResponse.json(created)
  } catch (error) {
    return NextResponse.json({ error: 'Failed to create config' }, { status: 500 })
  }
}

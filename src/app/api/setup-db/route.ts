import { NextResponse } from 'next/server'
import { makeLibsqlClient, ensureSchema } from '@/lib/ensure-schema'
import { verifyAdminRequest } from '@/lib/admin-session'

export async function GET() {
  try {
    /* (وN8-مج) للأدمن المسجل فقط — كان الراوت ده مفتوح لأي حد */
    var admGate = await verifyAdminRequest()
    if (!admGate) {
      return NextResponse.json({ ok: false, error: 'غير مصرح — تسجيل دخول الأدمن مطلوب' }, { status: 401 })
    }
    var client = makeLibsqlClient()
    if (!client) return NextResponse.json({ ok: false, error: 'DATABASE_URL not set' }, { status: 500 })

    var outcome = await ensureSchema(client, { force: true })

    try { await client.close() } catch (e) {}
    return NextResponse.json({ ok: true, missing: outcome.missing, results: outcome.results })
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error.message || String(error) }, { status: 500 })
  }
}

export async function POST() { return GET() }

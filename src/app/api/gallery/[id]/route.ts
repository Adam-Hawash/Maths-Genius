import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyAdminRequest } from '@/lib/admin-session'

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    /* (وN8-مج) للأدمن المسجل فقط — كان الراوت ده مفتوح لأي حد */
    var admGate = await verifyAdminRequest()
    if (!admGate) {
      return NextResponse.json({ error: 'غير مصرح — تسجيل دخول الأدمن مطلوب' }, { status: 401 })
    }
    const { id } = await params
    const body = await request.json()
    const { title, sortOrder } = body
    const image = await db.galleryImage.update({
      where: { id },
      data: { ...(title !== undefined && { title }), ...(sortOrder !== undefined && { sortOrder }) },
    })
    return NextResponse.json({ image })
  } catch (error) {
    console.error('Gallery update error:', error)
    return NextResponse.json({ error: 'Failed to update' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    /* (وN8-مج) للأدمن المسجل فقط — كان الراوت ده مفتوح لأي حد */
    var admGate2 = await verifyAdminRequest()
    if (!admGate2) {
      return NextResponse.json({ error: 'غير مصرح — تسجيل دخول الأدمن مطلوب' }, { status: 401 })
    }
    const { id } = await params
    await db.galleryImage.delete({ where: { id } })
    return NextResponse.json({ message: 'Deleted' })
  } catch (error) {
    console.error('Gallery delete error:', error)
    return NextResponse.json({ error: 'Failed to delete' }, { status: 500 })
  }
}

// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import { db, safeWrite } from '@/lib/db'
import { ADMIN_COOKIE, createAdminToken, getSessionSecret } from '@/lib/admin-session'

export var maxDuration = 10

/* (2026-ص4-ر) بيانات المشرف الرئيسية — رجّعناها زي ما كانت الأصل:
   math genius / '***REMOVED***' — طلب المستر: «ماث جينيس ما تلعبش في الباسورد بتاعتها»
   لو صف القاعدة اتزامن بالبيانات القديمة الغلط → أول دخول بالبيانات الأصلية
   بيرجّع صف القاعدة عليها (مصدر حقيقة واحد) */
var DEFAULT_EMAIL = '***REMOVED***'
var DEFAULT_PASSWORD = ''***REMOVED***''
var ADMIN_NAME = 'Mr.Wael Khodair'

/* ============================================================
   (وN8-مج) خنق القوة الغاشمة — 6 محاولات فاشلة في 10 دقايق لكل IP
   = قفل مؤقت 10 دقايق. دي الحماية اللي بتخلي تجربة كلمات السر
   بالقوة الغاشمة شبه مستحيلة
   ============================================================ */
var failLog: Record<string, { n: number; firstAt: number; until: number }> = {}
var FAIL_WINDOW = 10 * 60 * 1000
var FAIL_MAX = 6
var LOCK_MS = 10 * 60 * 1000

function clientIp(request: NextRequest): string {
  try {
    var xf = request.headers.get('x-forwarded-for') || ''
    if (xf) return String(xf.split(',')[0] || '').trim() || 'local'
  } catch (e) {}
  return 'local'
}

export async function POST(request: NextRequest) {
  var body
  try {
    body = await request.json()
  } catch (e) {
    return NextResponse.json({ error: 'طلب غير صالح' }, { status: 400 })
  }

  var email = body.email
  var password = body.password

  if (!email || !password) {
    return NextResponse.json({ error: 'البريد وكلمة المرور مطلوبين' }, { status: 400 })
  }

  // squash = strip ALL whitespace from both sides before comparing — the DB
  // may hold values like '***REMOVED***' and the admin may type them with
  // different spaces. Never fail on spaces.
  var squash = function (v: any) { return String(v || '').replace(/\s+/g, '').toLowerCase() }
  var cleanEmail = squash(email)
  var cleanPassword = squash(password)

  /* ===== (وN8-مج) خنق القوة الغاشمة ===== */
  var ip = clientIp(request)
  try {
    var rec = failLog[ip]
    if (rec && rec.until > Date.now()) {
      var mins = Math.ceil((rec.until - Date.now()) / 60000)
      return NextResponse.json({ error: 'محاولات كتير غلط — استنى ' + mins + ' دقيقة وجرب تاني' }, { status: 429 })
    }
  } catch (eT) {}

  /* الرفض الموحد — بيسجل المحاولة الفاشلة قبل ما يرد */
  var deny = function (msg?: string) {
    try {
      var now = Date.now()
      var r = failLog[ip]
      if (!r || now - r.firstAt > FAIL_WINDOW) {
        failLog[ip] = { n: 1, firstAt: now, until: 0 }
      } else {
        r.n++
        if (r.n >= FAIL_MAX) r.until = now + LOCK_MS
      }
    } catch (eF) {}
    return NextResponse.json({ error: msg || 'البريد أو كلمة المرور غلط' }, { status: 401 })
  }

  try {
    var admin = await db.admin.findFirst()

    if (!admin) {
      if (cleanEmail !== squash(DEFAULT_EMAIL) || cleanPassword !== squash(DEFAULT_PASSWORD)) {
        return deny()
      }
      admin = await safeWrite(function() {
        return db.admin.create({
          data: { email: DEFAULT_EMAIL, password: DEFAULT_PASSWORD, name: ADMIN_NAME },
        })
      })
    } else {
      if (cleanEmail !== squash(admin.email) || cleanPassword !== squash(admin.password)) {
        /* (2026-ص4-ر) بيانات القاعدة مختلفة → اللي بيكتب البيانات الأصلية بيدخل
           ومزامنة صف القاعدة عليها — وغير كده رفض زي ما هو */
        if (cleanEmail !== squash(DEFAULT_EMAIL) || cleanPassword !== squash(DEFAULT_PASSWORD)) {
          return deny()
        }
        var synced = await safeWrite(function() {
          return db.admin.update({
            where: { id: admin.id },
            data: { email: DEFAULT_EMAIL, password: DEFAULT_PASSWORD },
          })
        })
        if (synced) admin = synced
      }
    }

    var adminWithoutPassword = { id: admin.id, email: admin.email, name: admin.name, createdAt: admin.createdAt, updatedAt: admin.updatedAt }

    /* ===== (وN8-مج) إصدار جلسة موقعة في كوكي HttpOnly =====
       دي التذكرة اللي كل راوتات الأدمن بتتحقق منها — جافاسكريبت
       في أدوات المطوّر مش قادر يقراها ولا يزوّرها (توقيع HMAC-SHA256
       بسر موجود على السيرفر بس) */
    var secret = await getSessionSecret()
    var token = createAdminToken(String(admin.id), secret)
    var isHttps = false
    try {
      isHttps = (request.headers.get('x-forwarded-proto') || '') === 'https' ||
        (new URL(request.url).protocol || '') === 'https:'
    } catch (eU) {}

    delete failLog[ip]

    var res = NextResponse.json({
      message: 'تم تسجيل الدخول',
      admin: adminWithoutPassword,
    })
    res.cookies.set({
      name: ADMIN_COOKIE,
      value: token,
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      path: '/',
      maxAge: 90 * 24 * 60 * 60,
    })
    return res
  } catch (error) {
    console.error('Admin login error:', error)
    return NextResponse.json({ error: 'خطأ في السيرفر' }, { status: 500 })
  }
}

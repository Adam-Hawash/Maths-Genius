// @ts-nocheck
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { verifyAdminRequest } from "@/lib/admin-session";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
var DEFAULTS = {
  navbar_brand: "Math Genius",
  navbar_subtitle: "مستر وائل خضير",
  hero_badge: "منصة تعليمية متكاملة | Comprehensive Learning Platform",
  hero_title_line1: "Math Genius",
  hero_title_line2: "مستر وائل خضير",
  hero_subtitle: "نبسّط لك الرياضيات ونجعلها سهلة وممتعة! Algebra, Geometry, Formulas, Cheat Sheets — واجبات أسبوعية، امتحانات منتظمة، ومتابعة مستمرة لتقدّمك الأكاديمي.",
  hero_stat1_value: "8+",
  hero_stat1_label: "Grade Levels",
  hero_stat2_value: "100+",
  hero_stat2_label: "Video Lessons",
  hero_stat3_value: "24/7",
  hero_stat3_label: "Progress Tracking",
  hero_developer_url: "https://prime-developer-portfolio-11.vercel.app",
  hero_developer_label: "Hero Developer",
  footer_made_by_label: "Developed by Adam Hawash",
  prime_developer_url: "https://prime-developer-portfolio-11.vercel.app",
  schedule_title: "مواعيد السنتر",
  schedule_subtitle: "جدول مواعيد الحصص الأسبوعية لكل الصفوف الدراسية — اختر اليوم المناسب لك وتابع موعد حصتك",
  schedule_badge: "جدول الحصص الأسبوعي",
  schedule_footer_note: "جميع المواعيد بتوقيت القاهرة. لو عندك أي استفسار عن موعد حصتك تواصل معنا عبر واتساب.",
  schedule_brand: "Math Genius — Mr.Wael Khodair",
  schedule_data: "",
  instructor_name: "مستر وائل خضير",
  instructor_title: "Mathematics Specialist | معلم الرياضيات المتخصص",
  instructor_photo: "",
  features_title: "لماذا تختارنا؟ | Why Choose Us?",
  features_subtitle: "نقدّم لك تجربة تعليمية فريدة تجمع بين الشرح المبسط والتطبيق العملي في Algebra, Geometry, and More",
  feature1_title: "شرح مبسط | Simplified Explanations",
  feature1_desc: "شرح واضح ومبسط لكل درس رياضيات بطريقة تساعد الطالب على الفهم السريع والاستيعاب العميق لمفاهيم Algebra و Geometry الأساسية.",
  feature2_title: "فهم العمليات | Deep Understanding",
  feature2_desc: "نركّز على فهم العمليات الرياضية من الجذور وليس الحفظ فقط، مما يبني قدرة حقيقية على حل أي مسألة في Formulas و Problem Solving.",
  feature3_title: "حل المسائل | Step-by-Step Solutions",
  feature3_desc: "حل خطوة بخطوة للمسائل المعقدة مع Cheat Sheets وملخصات بصرية تسهّل الفهم والتذكّر.",
  feature4_title: "تحضير وامتحانات | Reviews & Exams",
  feature4_desc: "تحضير شامل ومراجعات دورية واختبارات أسبوعية لضمان التفوّق والاستعداد الكامل للامتحانات النهائية.",
  grades_title: "السنوات الدراسية",
  grades_subtitle: "اختر صفك الدراسي للوصول إلى المحتوى التعليمي المخصص لك",
  tips_badge: "نصائح للتفوّق | Tips for Excellence",
  tips_title: "نصائح المستر | Tips",
  tips_subtitle: "نصائح ذهبية من مستر وائل خضير للتفوّق في الرياضيات — Golden advice from Mr.Wael Khodair",
  tips_card1_title: "حدد وقت يومي للمراجعة",
  tips_card1_title_en: "Set Daily Review Time",
  tips_card1_desc: "خصص 20-30 دقيقة كل يوم لمراجعة ما تعلمته. الاستمرارية هي مفتاح التفوّق في الرياضيات. Dedicate 20-30 minutes daily for review.",
  tips_card2_title: "ركز على الفهم وليس الحفظ",
  tips_card2_title_en: "Focus on Understanding, Not Memorization",
  tips_card2_desc: "حاول فهم لماذا وليس كيف فقط. الفهم العميق يبقي المعلومة لفترة أطول ويساعدك في حل مسائل جديدة. Understand why, not just how.",
  tips_card3_title: "حل مسائل إضافية كل يوم",
  tips_card3_title_en: "Solve Extra Problems Daily",
  tips_card3_desc: "لا تكتفي بالواجبات فقط. حل مسائل إضافية من الكتاب المدرسي لتعزيز مهاراتك. Practice beyond homework for stronger skills.",
  tips_card4_title: "لا تتردد في السؤال",
  tips_card4_title_en: "Never Hesitate to Ask",
  tips_card4_desc: "إذا لم تفهم شيئاً اسأل فوراً. السؤال الجيد هو بداية الفهم العميق. Ask immediately when something is unclear.",
  guide_badge: "دليلك التعليمي | Learning Guide",
  guide_title: "كيف تستخدم المنصة؟ | How to Use the Platform",
  guide_subtitle: "ست خطوات بسيطة لتبدأ رحلتك التعليمية في Math Genius — Six simple steps to begin your learning journey",
  guide_card1_title: "تسجيل حسابك",
  guide_card1_title_en: "Register",
  guide_card1_desc: "أنشئ حسابك في المنصة بسرعة وسهولة. اختر صفّك الدراسي وابدأ رحلتك التعليمية فوراً. Create your account quickly and start learning.",
  guide_card2_title: "مشاهدة الدروس",
  guide_card2_title_en: "Watch Lessons",
  guide_card2_desc: "تابع شروحات مبسّطة ومتسلسلة لكل درس رياضيات بأسلوب تفاعلي يجعل الفهم أسهل. Watch simplified, step-by-step video lessons.",
  guide_card3_title: "حل الواجبات",
  guide_card3_title_en: "Homework",
  guide_card3_desc: "أكمل واجباتك الأسبوعية وحلّ التمارين لتثبيت المعلومات واختبار فهمك. Complete weekly homework to reinforce your learning.",
  guide_card4_title: "أداء الامتحانات",
  guide_card4_title_en: "Take Exams",
  guide_card4_desc: "شارك في الامتحانات الدورية لمتابعة مستوايك والاستعداد للامتحانات النهائية. Take periodic exams to track your progress.",
  guide_card5_title: "بطاقات تعليمية",
  guide_card5_title_en: "Flashcards",
  guide_card5_desc: "استخدم البطاقات التعليمية لمراجعة المصطلحات والقوانين الرياضية بشكل سريع. Review formulas and terms with flashcards.",
  guide_card6_title: "تحديات ومسابقات",
  guide_card6_title_en: "Challenges",
  guide_card6_desc: "تنافس مع زملائك في تحديات رياضية ممتعة واربح مراكز متقدمة. Compete in fun math challenges with your classmates.",
  gallery_title: "صور طلابي الأعزاء | My Beloved Students",
  gallery_subtitle: "لحظات مميزة من رحلتنا التعليمية — Moments from our educational journey",
  social_facebook: "",
  social_whatsapp_channel: "",
  social_instagram: "",
  social_youtube: "",
  whatsapp_number: "201017201680",
  footer_brand: "Math Genius",
  footer_copyright: "جميع الحقوق محفوظة لـ أدهم حواش",
  favicon_url: "",
  tips_bg_image: "",
  tips_section_image: "",
  resend_api_key: "",
  payment_vodafone_cash: "",
  payment_instapay: "",
  payment_fawry: "",
  howto_video_url: "",
  howto_video_kind: "link",
  intro_video_url: "",
  teacher_video_url: "",
  video_sequence_lock: "1",
  student_auto_approve: "1"
};
const SECRET_KEY_PATTERN = /apikey|secret|token|password|webhook|private|bearer|credential|vapidprivate/i;
const SYSTEM_KEYS = ["adminsessionsecret", "sessionsecretv1", "pwdsecurev1", "pwdforcereset", "deviceresetv5", "adminsecretrotatedv1", "msgchannel"];
const JUNK_KEYS = ["id", "isadmin", "role", "name", "totalpoints", "testcheckonly"];
function normKey(key) {
  return String(key || "").toLowerCase().replace(/[\s_-]+/g, "");
}
function isSecretKey(key) {
  var k = normKey(key);
  if (SYSTEM_KEYS.indexOf(k) !== -1) return true;
  if (JUNK_KEYS.indexOf(k) !== -1) return true;
  return SECRET_KEY_PATTERN.test(k);
}
export async function GET(request) {
  try {
    var configs = await db.siteConfig.findMany();
    var map = Object.assign({}, DEFAULTS);
    for (var i = 0; i < configs.length; i++) {
      var c = configs[i];
      if (isSecretKey(c.key)) continue;
      map[c.key] = c.value;
    }
    var res = NextResponse.json(map);
    var isFresh = false;
    try {
      isFresh = new URL(request.url).searchParams.has("fresh");
    } catch (eU) {
    }
    res.headers.set("Cache-Control", isFresh ? "private, no-store" : "public, s-maxage=60, stale-while-revalidate=300");
    return res;
  } catch (error) {
    console.error("Config fetch error:", error);
    var errRes = NextResponse.json(Object.assign({}, DEFAULTS));
    errRes.headers.set("Cache-Control", "private, no-store");
    return errRes;
  }
}
export async function PUT(request) {
  try {
    /* التحصين v2: تعديل إعدادات المنصة للأدمن بس + 10 طلبات كتابة/دقيقة */
    var cfgAdmin = await verifyAdminRequest();
    if (!cfgAdmin) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    var cfgBlocked = rateLimitRequest(request, {
      key: "config-put:ip:" + clientIp(request),
      limit: 10,
      message: "طلبات كتابة كتيرة أوي — استنى دقيقة"
    });
    if (cfgBlocked) return cfgBlocked;
    var body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
    }
    var keys = Object.keys(body);
    /* (و158) إصلاح «خطأ في الحفظ: 400 طلب كبير أوي» بطلب المستر: لوحة
       الإعدادات بتضغط حفظ فبتنبعت بيها كل مفاتيح الكونفج المقروءة —
       ومع كثرة المفاتيح المحفوظة في القاعدة العدد بيعدي 80 فالطلب بيرفض
       غلط. السقف بقى 300 مفتاح — لسه محدود ضد أي تلاعب وبياخد كل مفاتيح
       المنصة الفعلية */
    if (keys.length > 300) {
      return NextResponse.json({ error: "طلب كبير أوي" }, { status: 400 });
    }
    var upserts = [];
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var value = body[key];
      if (String(key).length > 120) {
        return NextResponse.json({ error: "مفتاح غير صالح" }, { status: 400 });
      }
      if (String(value).length > 400000) {
        return NextResponse.json({ error: "قيمة كبيرة أوي" }, { status: 400 });
      }
      if (key === "error" || key === "defaults" || key === "grades_data" || key === "schedule_data" || key === "favicon_reset_v1") continue;
      upserts.push(
        db.siteConfig.upsert({
          where: { key },
          update: { value: String(value), updatedAt: /* @__PURE__ */ new Date() },
          create: { key, value: String(value) }
        })
      );
    }
    if (upserts.length > 0) {
      await safeWrite(function() {
        return db.$transaction(upserts);
      });
    }
    return NextResponse.json({ message: "Config updated" });
  } catch (error) {
    console.error("Config update error:", error);
    return NextResponse.json({ error: "Failed to update config", detail: error.message, code: error.code }, { status: 500 });
  }
}

import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/theme-provider";
import { RadixDirection } from "@/components/RadixDirection";
import { AIAssistant } from "@/components/student/AIAssistant";
import { RecordingGuard } from "@/components/RecordingGuard";
import { DevToolsGuard } from "@/components/DevToolsGuard";
import { FloatingInstallButton } from "@/components/InstallPwaButton";
import { DeviceMessages } from "@/components/DeviceMessages";
import { SwSelfHeal } from "@/components/SwSelfHeal";
import { LangBoot } from "@/lib/i18n";
import { GATE_PATCH } from "@/lib/gate";
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"]
});
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"]
});
export var metadata = {
  title: "Math Genius - Mr.Wael Khodair",
  description: "منصة Math Genius - مستر وائل خضير. تبسيط الرياضيات، واجبات أسبوعية، امتحانات منتظمة، ومتابعة مستمرة للتقدم.",
  /* (2026-و106) PWA — المنصة تتنصّب كتطبيق من كروم على الموبايل */
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Maths Genius"
  },
  icons: {
    /* (2026-و112) مفيش لوجو Z — أيقونة المنصة الرسمية (صورة المستر باسم Math Genius) —
       دي اللي بتظهر في نافذة حفظ كلمات السر في كروم (طلب المستر) */
    icon: "/pwa-icon-192.png",
    apple: "/apple-touch-icon.png"
  }
};
export default async function RootLayout({
  children
}) {
  var initialConfig = {};
  try {
    var dbPromise = import("@/lib/db").then(function(dbModule) {
      return dbModule.db.siteConfig.findMany();
    });
    var configs = await Promise.race([
      dbPromise,
      new Promise(function(resolve) {
        setTimeout(function() {
          resolve([]);
        }, 3e3);
      })
    ]);
    /* (و151) التحصين الأمني الحرج: منع أي أسرار من الوصول للمتصفح إطلاقًا —
       الفاحص اكتشف إن admin_session_secret (سر توقيع جلسات الأدمن)
       كان بيتسرّل في window.__INITIAL_CONFIG__ على كل صفحة لكل زائر —
       دلوقتي نفس فلترة الأسرار بتاعة مسارات الـ API بتتنطبق هنا:
       مفتاح أي سر/توكن/باسورد/ويبهوك ما يخرجش من السيرفر أبدًا */
    var SECRET_CONFIG_KEYS = ["admin_session_secret", "msg_channel", "session_secret"];
    var SECRET_KEY_PATTERN = /apikey|secret|token|password|webhook|private|bearer|credential|vapidprivate|pwd|device/i;
    var SYSTEM_KEYS = ["adminsessionsecret", "sessionsecretv1", "pwdsecurev1", "pwdforcereset", "deviceresetv5", "adminsecretrotatedv1", "adminsecretrotatedv2", "msgchannel"];
    var JUNK_KEYS = ["id", "isadmin", "role", "name", "totalpoints", "testcheckonly"];
    var layoutIsSecretKey = function(key) {
      var k = String(key || "").toLowerCase().replace(/[\s_-]+/g, "");
      if (SECRET_CONFIG_KEYS.indexOf(String(key || "")) !== -1) return true;
      if (SYSTEM_KEYS.indexOf(k) !== -1) return true;
      if (JUNK_KEYS.indexOf(k) !== -1) return true;
      return SECRET_KEY_PATTERN.test(k);
    };
    for (var i = 0; i < configs.length; i++) {
      if (layoutIsSecretKey(configs[i].key)) continue;
      initialConfig[configs[i].key] = configs[i].value;
    }
  } catch (e) {
  }
  var faviconUrl = initialConfig.favicon_url || "/pwa-icon-192.png";
  if (typeof faviconUrl !== "string" || faviconUrl === "" || faviconUrl.indexOf("logo.svg") !== -1) {
    faviconUrl = "/pwa-icon-192.png";
  }
  return <html lang="en" dir="ltr" translate="no" suppressHydrationWarning>
      <head>
      <meta name="google" content="notranslate" />
        {
    /* (و64) سكريبت مبكر — الثيم (ليلي/نهاري) واللغة بيتريّكوا قبل أول رسم
       عشان مفيش وميض غلط: الثيم من مفتاح next-themes «theme» والافتراضي ليلي.
       (2026-و79) اللغة الافتراضية بقت **إنجليزي LTR** — طلب المستر الحرفي:
       «اللغة الإنجليزية تبقى هي اللغة الأساسية، الطالب يفتح يلاقيها» —
       اللي مختار عربي (mg_lang=ar) الاتجاه بيتقلب RTL قبل أول رسم */
  }
        <script
    dangerouslySetInnerHTML={{
      __html: "try{var t=localStorage.getItem('theme');var c=(t==='light'?'light':'dark');var el=document.documentElement;el.classList.remove('dark','light');el.classList.add(c);el.style.colorScheme=c;if(localStorage.getItem('mg_lang')==='ar'){el.lang='ar';el.dir='rtl'}}catch(e){}"
    }}
  />
        {
    /* Cairo via Google Fonts CDN (avoids Turbopack build error) */
  }
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
    rel="preconnect"
    href="https://fonts.gstatic.com"
    crossOrigin="anonymous"
  />
        <link
    href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&display=swap"
    rel="stylesheet"
  />

        {
    /* Favicon — user's custom image, NO Z logo */
  }
        <link rel="icon" href={faviconUrl} />

        {
    /* (2026-و106) PWA — manifest + ثيم الموبايل + أيقونة الشاشة الرئيسية */
  }
        <meta name="theme-color" content="#2D2D2D" />
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />

        {
    /* (2026-و108) سبلاش فتح التطبيق — صورة المستر باسم المنصة على خلفية داكنة */
  }
        <link rel="apple-touch-startup-image" media="(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3)" href="/splash-1290x2796.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3)" href="/splash-1284x2778.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3)" href="/splash-1179x2556.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3)" href="/splash-1170x2532.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3)" href="/splash-1125x2436.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2)" href="/splash-828x1792.png" />
        <link rel="apple-touch-startup-image" media="(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2)" href="/splash-750x1334.png" />

        {
    /* Inject config server-side for instant client access */
  }
        <script
    dangerouslySetInnerHTML={{
      __html: "(function(){try{var rx=/(?:\\+?20|0)?1[0125][0-9]{8}/g;var clean=function(s){try{return String(s).replace(rx,'01**** ****')}catch(e){return s}};var wrap=function(fn){if(typeof fn!=='function')return fn;return function(){try{var a=Array.prototype.slice.call(arguments||[]);for(var i=0;i<a.length;i++){if(typeof a[i]==='string')a[i]=clean(a[i]);else if(a[i]&&typeof a[i]==='object'){try{a[i]=JSON.parse(clean(JSON.stringify(a[i])))}catch(e2){}}}return fn.apply(console,a)}catch(e3){try{return fn.apply(console,arguments)}catch(e4){}}}};try{console.log=wrap(console.log);console.warn=wrap(console.warn);console.error=wrap(console.error);console.info=wrap(console.info);console.debug=wrap(console.debug)}catch(e5){}}catch(e){}});"
    }}
  />
        <script
    dangerouslySetInnerHTML={{
      __html: "window.__INITIAL_CONFIG__=" + JSON.stringify(initialConfig)
    }}
  />
      </head>
      <body
    className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
    style={{ fontFamily: "Cairo, sans-serif" }}
  >
        {/* بوابة العملاء — بتشتغل قبل أي كود تاني: كل نداءات API من
            المنصة بتبعت X-App-Gate، ونداءات الكونسول اليدوية بترجّع
            Forbidden من الـ middleware بطلب المستر الحرفي */}
        <script dangerouslySetInnerHTML={{ __html: GATE_PATCH }} />
        <ThemeProvider><RadixDirection>{children}</RadixDirection></ThemeProvider>
        {
    /* (و64) قراءة اللغة المحفوظة وتطبيقها على <html> */
  }
        <LangBoot />
        {
    /* (و47) المساعد الذكي رجع زي ما كان — المستر طلب رجوعه بنفس المميزات (شيرين بس هي اللي اتشالت) */
  }
        <AIAssistant />
        {
    /* (2026-و109) طلب المستر: الزرار الثابت — زر عايم مثبت على الشاشة في كل الصفحات
       (الرئيسية + الطالب + الأدمن) بيختفي بس بعد التثبيت الفعلي */
  }
        <FloatingInstallButton />
        {
    /* (2026-و111) رسايل حل الشكاوى للجهاز — أول ما الطالب يفتح المنصة
       من الجهاز اللي بعت منه الشكوى تظهرله رسالة الأدمن بالحل */
  }
        <DeviceMessages />
        {
    /* (و153) الشفاء الذاتي للـ Service Worker */
  }
        <SwSelfHeal />
        {
    /* حماية عامة من التسجيل/التصوير + أدوات المطوّر في كل الصفحات */
  }
        <RecordingGuard />
        {
    /* (ر8) الحارس الموحد — تنبيه الفيديو بمهلة الأدمن + سودة فورية عند فتح أدوات المطوّر + رفض نهائي يرجّعه الأدمن فقط (طلب المستر الحرفي) */
  }
        <DevToolsGuard />
        <Toaster />
        {
    /* Toaster بتاع sonner — كل رسائل التنبيه في المنصة بتستخدمه (toast من sonner) */
  }
        <SonnerToaster position="top-center" richColors closeButton expand={false} />
        {
    /* (2026-و106) تسجيل Service Worker الخاص بالتثبيت كتطبيق (PWA) */
  }
        <script
    dangerouslySetInnerHTML={{
      __html: "try{if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}}catch(e){}"
    }}
  />
      </body>
    </html>;
}

"use client";
import { useState, useEffect, use } from "react";
import Link from "next/link";
import { Lock, CreditCard, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { SecurePlayerModal } from "@/components/student/SecurePlayerModal";
export default function VideoDetailPage({ params }) {
  const resolvedParams = use(params);
  const videoId = resolvedParams.id;
  const [video, setVideo] = useState(null);
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [ticket, setTicket] = useState("");
  const [ticketErr, setTicketErr] = useState("");
  useEffect(() => {
    let currentStudent = null;
    try {
      const stored = localStorage.getItem("mg_student") || localStorage.getItem("student") || localStorage.getItem("user");
      if (stored) {
        currentStudent = JSON.parse(stored);
        setStudent(currentStudent);
      }
    } catch (e) {
    }
    async function askTicket(sObj) {
      const tRes = await fetch(`/api/video-ticket?videoId=${videoId}&studentId=${encodeURIComponent((sObj && sObj.id) || "")}&phone=${encodeURIComponent((sObj && sObj.phone) || "")}`);
      let tData = null;
      try { tData = await tRes.json(); } catch (eJ) { tData = {}; }
      return { tRes, tData };
    }
    async function load() {
      try {
        const sId = currentStudent?.id || "";
        const res = await fetch(`/api/videos/${videoId}?studentId=${sId}`);
        if (res.ok) {
          const data = await res.json();
          setVideo(data);
          if (data.isUnlocked && !data.isLocked) {
            let tk = await askTicket(currentStudent);
            /* (و154) إصلاح ذاتي: فشل الملكية؟ حدّث الهوية من الجلسة الموقعة
               على السيرفر وجرّب مرة واحدة بالحساب الطازة */
            if (!(tk.tRes.ok && tk.tData && tk.tData.ok && tk.tData.ticket)) {
              try {
                const rr = await fetch("/api/student-session/refresh", { method: "POST" });
                if (rr.ok) {
                  const rd = await rr.json();
                  if (rd && rd.ok && rd.student && rd.student.id) {
                    currentStudent = rd.student;
                    try { localStorage.setItem("mg_student", JSON.stringify(rd.student)); } catch (eLs) {}
                    setStudent(rd.student);
                    tk = await askTicket(currentStudent);
                  }
                }
              } catch (eR) {}
            }
            if (tk.tRes.ok && tk.tData && tk.tData.ok && tk.tData.ticket) setTicket(tk.tData.ticket);
            else setTicketErr((tk.tData && tk.tData.error) || "الفيديو مش متاح — لو دفعت تواصل مع الإدارة");
          }
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [videoId]);
  if (loading) return <div className="p-12 text-center font-bold text-slate-600">جاري تحميل الدرس...</div>;
  if (!video) return <div className="p-12 text-center text-red-500 font-bold">الفيديو غير موجود</div>;
  const isUnlocked = video.isUnlocked === true && video.isLocked !== true;
  return <div className="max-w-5xl mx-auto px-4 py-8 space-y-6" dir="rtl">
      <Link href="/videos" className="inline-flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-blue-600">
        <ArrowRight className="w-4 h-4" /> العودة للمكتبة
      </Link>

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b pb-4">
        <div>
          <span className="text-xs bg-blue-100 text-blue-800 font-bold px-3 py-1 rounded-lg">
            {video.grade || "أولى بكالوريا"}
          </span>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 mt-2">{video.title}</h1>
        </div>

        <div>
          {
    /* (ر17) شيلنا «حسابك مفعل (اشتراك شامل)» خالص بطلب المستر — الدفع فردي
      لكل فيديو لكل الطلاب: مفيش طالب مدفوع ولا اشتراك شامل بيجيب درس بفلوس
      ببلاش — البادج بيقول حالة الدرس نفسها بلا استثناء */
  }
          {student?.role === "admin" ? <span className="bg-emerald-100 text-emerald-800 px-3.5 py-1.5 rounded-xl font-bold text-xs inline-flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" /> معاينة أدمن
            </span> : !video.price || Number(video.price) === 0 ? <span className="bg-blue-100 text-blue-800 px-3 py-1 rounded-xl font-bold text-xs">درس مجاني</span> : isUnlocked ? <span className="bg-emerald-100 text-emerald-800 px-3.5 py-1.5 rounded-xl font-bold text-xs inline-flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" /> مفعّل ليك — تقدر تشوفه
            </span> : <span className="bg-amber-100 text-amber-900 px-3 py-1 rounded-xl font-bold text-xs">
              درس بفلوس — سعره {video.price} ج.م — الدفع مطلوب لكل الطلاب
            </span>}
        </div>
      </div>

      <div className="bg-slate-950 rounded-3xl overflow-hidden shadow-2xl border border-slate-800">
        {!isUnlocked ? <div className="aspect-video flex flex-col items-center justify-center p-8 text-center text-white space-y-4">
            <div className="w-20 h-20 bg-red-500/20 text-red-400 rounded-3xl flex items-center justify-center border border-red-500/30">
              <Lock className="w-10 h-10" />
            </div>
            <h2 className="text-2xl font-black">هذا الدرس مقفل</h2>
            <p className="text-slate-400 text-sm">
              لم يتم تفعيل هذا الفيديو لحسابك بعد. سعر التفعيل:{" "}
              <span className="text-amber-400 font-bold text-lg">{video.price} ج.م</span>
            </p>
            <Link
    href={`/payment?videoId=${video.id}&price=${video.price}&title=${encodeURIComponent(video.title)}`}
    className="px-8 py-3.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-2xl text-sm transition-all inline-flex items-center gap-2 shadow-lg"
  >
              <CreditCard className="w-5 h-5" />
              الانتقال لصفحة الدفع لتفعيل الدرس
            </Link>
          </div> : ticket ? <div className="aspect-video bg-black relative">
            {
    /* المشغل الآمن — تذكرة واحدة الاستخدام، مفيش أي لينك في الصفحة */
  }
            <SecurePlayerModal
    ticket={ticket}
    title={video.title}
    poster={video.thumbnail || video.thumb || void 0}
    videoId={video.id}
    studentId={student?.id}
    onClose={function() {
      setTicket("");
    }}
  />
          </div> : <div className="aspect-video bg-black flex flex-col items-center justify-center gap-4 text-slate-300 text-sm">
            {ticketErr ? <>
                <p className="text-red-400 font-bold">{ticketErr}</p>
                <button
    type="button"
    onClick={function() {
      setTicketErr("");
      const sId = student?.id || "";
      fetch(`/api/video-ticket?videoId=${videoId}&studentId=${encodeURIComponent(sId)}&phone=${encodeURIComponent(student?.phone || "")}`).then(function(r) {
        return r.json();
      }).then(function(d) {
        if (d && d.ok && d.ticket) setTicket(d.ticket);
        else setTicketErr(d.error || "الفيديو مش متاح");
      }).catch(function() {
        setTicketErr("حصل خطأ في التشغيل");
      });
    }}
    className="px-6 py-3 bg-white/10 hover:bg-white/20 rounded-xl font-bold text-white transition-colors"
  >
                  جرب تشغيل تاني
                </button>
              </> : <>
                <Loader2 className="w-8 h-8 text-slate-600 animate-spin" />
                <p>جاري فتح المشغل الآمن...</p>
              </>}
          </div>}
      </div>
    </div>;
}

"use client";
import { useEffect } from "react";
import { getDeviceCandidates, getDeviceId } from "@/lib/device";
const BAN_KEY = "dv_guard_banned";
const WARN_KEY = "dv_guard_warned";
const TAB_LOCK_KEY = "dv_guard_tab_locked";
export function DevToolsGuard() {
  useEffect(function() {
    if (typeof window === "undefined") return;
    try {
      for (var li = 0; li < localStorage.length; li++) {
        var lk = localStorage.key(li) || "";
        if (/admin/i.test(lk)) return;
      }
    } catch (e) {
    }
    function baseStyles() {
      return "position:fixed;inset:0;z-index:2147483647;background:#000;display:flex;align-items:center;justify-content:center;direction:rtl;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#fff;text-align:center;padding:24px";
    }
    function ensureOverlay() {
      var o = document.getElementById("dv-guard");
      if (!o) {
        o = document.createElement("div");
        o.id = "dv-guard";
        o.setAttribute("role", "alert");
        o.setAttribute("aria-live", "assertive");
        o.style.cssText = baseStyles();
        document.body.appendChild(o);
        try {
          document.body.style.overflow = "hidden";
        } catch (e) {
        }
      }
      return o;
    }
    function pausePlayer() {
      try {
        window.dispatchEvent(new CustomEvent("mg_guard_pause"));
      } catch (e) {
      }
    }
    function renderWarning() {
      var o = ensureOverlay();
      o.innerHTML = '<div style="max-width:540px;display:flex;flex-direction:column;align-items:center;gap:16px"><div style="font-size:60px;line-height:1">🛡️</div><div style="font-size:24px;font-weight:900">أدوات المطوّر ممنوعة على المنصة</div><div style="font-size:15px;color:#fca5a5;font-weight:800;line-height:1.9">لو فتحتها مرة تانية — <b style="color:#ef4444">حسابك هيتقفل من المنصة</b> والمنصة هتبقى شاشة سودة على جهازك</div><div style="font-size:13px;color:#d4d4d8;line-height:1.9">اقفل أدوات المطوّر دلوقتي ورجّع الصفحة زي ما كانت</div><div style="font-size:12px;color:#71717a">تم رصد المحاولة دي على السيرفر</div></div>';
    }
    function renderFinal() {
      try {
        document.body.style.overflow = "hidden";
      } catch (e) {
      }
      var o = ensureOverlay();
      o.innerHTML = '<div style="max-width:560px;display:flex;flex-direction:column;align-items:center;gap:16px"><div style="font-size:60px;line-height:1">⛔</div><div style="font-size:26px;font-weight:900">اتقفل الدخول للمنصة</div><div style="font-size:14px;color:#d4d4d8;line-height:1.9">أدوات المطوّر ممنوعة تمامًا — فتحتها بعد التحذير.<br/>الحساب المرتبط بالجهاز ده اتقفل وده مكان دايم.</div><div style="font-size:12px;color:#71717a">لو ده حصل بالغلط كلم المستر وهو يراجع الموضوع</div></div>';
    }
    function hideOverlay() {
      var o = document.getElementById("dv-guard");
      if (o && o.parentNode) o.parentNode.removeChild(o);
      try {
        document.body.style.overflow = "";
      } catch (e) {
      }
    }
    function readStudentId() {
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i) || "";
          if (/admin/i.test(k)) continue;
          if (k === "ln" || /student/i.test(k)) {
            var raw = localStorage.getItem(k) || "";
            if (raw && raw.charAt(0) === "{") {
              var o = JSON.parse(raw);
              if (o && o.id) return String(o.id);
            }
          }
        }
      } catch (e) {
      }
      return "";
    }
    function reportStrike(offense) {
      try {
        var payload = { offense, studentId: readStudentId() };
        try {
          payload.candidates = getDeviceCandidates();
          payload.deviceId = getDeviceId();
        } catch (e) {
        }
        fetch("/api/security/devtools-strike", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          keepalive: true
        }).catch(function() {
        });
      } catch (e) {
      }
    }
    function clearSessions() {
      try {
        var kill = [];
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i) || "";
          if (k === "ln" || /student|parent/i.test(k)) kill.push(k);
        }
        for (var j = 0; j < kill.length; j++) localStorage.removeItem(kill[j]);
      } catch (e) {
      }
    }
    function punish() {
      try {
        localStorage.setItem(BAN_KEY, "1");
      } catch (e) {
      }
      try {
        sessionStorage.setItem(TAB_LOCK_KEY, "1");
      } catch (e) {
      }
      clearSessions();
      reportStrike(2);
      pausePlayer();
      renderFinal();
    }
    var warnActive = false;
    var cleanStreak = 0;
    var done = false;
    function onDetected() {
      if (done) return;
      var warned = false;
      try {
        warned = localStorage.getItem(WARN_KEY) === "1";
      } catch (e) {
      }
      if (!warned) {
        try {
          localStorage.setItem(WARN_KEY, "1");
        } catch (e) {
        }
        warnActive = true;
        renderWarning();
        pausePlayer();
        reportStrike(1);
      } else {
        done = true;
        punish();
      }
    }
    function tick() {
      if (done) return;
      var open = false;
      try {
        var trap = {};
        var fired = false;
        Object.defineProperty(trap, "dv", {
          configurable: false,
          enumerable: true,
          get: function() {
            fired = true;
            return 1;
          }
        });
        console.log("%c ", trap);
        console.clear && console.clear();
        open = fired;
      } catch (e) {
        open = false;
      }
      if (open) {
        cleanStreak = 0;
        onDetected();
      } else if (warnActive) {
        cleanStreak++;
        if (cleanStreak >= 3) {
          warnActive = false;
          cleanStreak = 0;
          hideOverlay();
        }
      }
      if (warnActive && !document.getElementById("dv-guard")) renderWarning();
    }
    var banned = false;
    try {
      banned = localStorage.getItem(BAN_KEY) === "1";
    } catch (e) {
    }
    try {
      if (sessionStorage.getItem(TAB_LOCK_KEY) === "1") banned = true;
    } catch (e) {
    }
    if (banned) {
      done = true;
      renderFinal();
      return;
    }
    var timer = setInterval(tick, 1200);
    return function() {
      clearInterval(timer);
    };
  }, []);
  return null;
}

// @ts-nocheck
"use client";
/* ============================================================
   (و137) تفعيل الإشعارات لموبايلات الطلاب — بالحرف بطلب المستر:
   «تدي اشعارات على كل الموبايلات واشعارات اول ما الطالب يفتح
   الموبايل يقول له سجل دخول في تحدي جديد نزل».
   نفس منظومة أولياء الأمور بالظبط (نفس الـ SW ونفس الـ VAPID)
   بس الاشتراك بيتسجّل kind=student برقم الطالب المسجّل.
   ============================================================ */
import { urlBase64ToUint8Array, detectPushContext } from "@/lib/parent-push-client";

var wait = function(ms) {
  return new Promise(function(r) {
    setTimeout(r, ms);
  });
};

function flagKey(phone) {
  return "student_push_enabled_" + String(phone || "");
}

export function isStudentPushEnabled(phone) {
  try {
    return String(localStorage.getItem(flagKey(phone)) || "") === "1";
  } catch (e) {
    return false;
  }
}

export function setStudentPushFlag(phone, on) {
  try {
    if (on) localStorage.setItem(flagKey(phone), "1");
    else localStorage.removeItem(flagKey(phone));
  } catch (e) {
  }
}

async function ensureSWReady() {
  var reg = null;
  try {
    reg = await navigator.serviceWorker.getRegistration("/");
  } catch (e0) {
    reg = null;
  }
  if (!reg) {
    reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } else {
    try {
      reg.update();
    } catch (e1) {
    }
  }
  var start = Date.now();
  while (!reg.active && Date.now() - start < 6e3) {
    await wait(150);
  }
  if (!reg.active) {
    try {
      await Promise.race([
        navigator.serviceWorker.ready,
        new Promise(function(_, rej) {
          setTimeout(function() {
            rej(new Error("timeout"));
          }, 5e3);
        })
      ]);
    } catch (e2) {
    }
  }
  return reg;
}

function subKeyMatches(sub, publicKey) {
  try {
    if (!sub || !sub.options || !sub.options.applicationServerKey) return false;
    var buf = sub.options.applicationServerKey;
    var bytes = new Uint8Array(buf);
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    var b64 = btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return b64 === String(publicKey || "").replace(/=+$/, "");
  } catch (e) {
    return false;
  }
}

export async function enableStudentPush(phone) {
  var out = { ok: false, reason: "" };
  try {
    if (!phone) return { ok: false, reason: "no-phone" };
    var ctx = detectPushContext();
    if (ctx === "inapp") return { ok: false, reason: "inapp" };
    if (ctx === "ios-browser") return { ok: false, reason: "ios-browser" };
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      return { ok: false, reason: "unsupported" };
    }
    var perm = await Notification.requestPermission();
    if (perm !== "granted") return { ok: false, reason: perm === "denied" ? "denied" : "dismissed" };
    var reg = await ensureSWReady();
    if (!reg || !reg.active) return { ok: false, reason: "sw-failed" };
    var publicKey = "";
    for (var ki = 0; ki < 2 && !publicKey; ki++) {
      try {
        var keyRes = await fetch("/api/push/vapid", { cache: "no-store" });
        var keyJson = await keyRes.json();
        publicKey = String(keyJson && keyJson.publicKey || "");
        if (!keyJson.ok) publicKey = "";
      } catch (kErr) {
      }
      if (!publicKey && ki === 0) await wait(500);
    }
    if (!publicKey) return { ok: false, reason: "no-key" };
    var sub = null;
    try {
      var existing = await reg.pushManager.getSubscription();
      if (existing && subKeyMatches(existing, publicKey)) {
        sub = existing;
      } else if (existing) {
        try {
          await existing.unsubscribe();
        } catch (eUn) {
        }
        await wait(300);
      }
    } catch (eGet) {
    }
    if (!sub) {
      for (var si = 0; si < 3 && !sub; si++) {
        try {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey)
          });
        } catch (sErr) {
          await wait(si === 0 ? 350 : 800);
        }
      }
      if (!sub) return { ok: false, reason: "subscribe-failed" };
    }
    var saved = false;
    for (var sv = 0; sv < 2 && !saved; sv++) {
      try {
        var saveRes = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ kind: "student", studentId: phone, subscription: sub.toJSON() })
        });
        var saveJson = await saveRes.json();
        if (saveRes.ok && saveJson && saveJson.ok) saved = true;
      } catch (svErr) {
      }
      if (!saved && sv === 0) await wait(700);
    }
    if (!saved) return { ok: false, reason: "save-failed" };
    setStudentPushFlag(phone, true);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: "error" };
  }
}

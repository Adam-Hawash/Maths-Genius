"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Smartphone, X, Download } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
var _moduleDeferred = null;
var _promptWaiters = [];
if (typeof window !== "undefined") {
  try {
    window.addEventListener("beforeinstallprompt", function(e) {
      e.preventDefault();
      _moduleDeferred = e;
      var waiters = _promptWaiters.splice(0);
      for (var i = 0; i < waiters.length; i++) waiters[i](_moduleDeferred);
    });
  } catch (e) {
  }
}
function waitForInstallPrompt(ms) {
  return new Promise(function(resolve) {
    if (_moduleDeferred) {
      resolve(_moduleDeferred);
      return;
    }
    var done = false;
    var to = setTimeout(function() {
      if (!done) {
        done = true;
        var ws = _promptWaiters.filter(function(w) {
          return w !== onEvt;
        });
        _promptWaiters = ws;
        resolve(null);
      }
    }, ms);
    var onEvt = function(e) {
      if (!done) {
        done = true;
        clearTimeout(to);
        resolve(e);
      }
    };
    _promptWaiters.push(onEvt);
  });
}
function usePwaInstall() {
  var T = useT();
  const [deferred, setDeferred] = useState(null);
  const [isIos, setIsIos] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [showHint, setShowHint] = useState(false);
  useEffect(function() {
    var alone = false;
    try {
      alone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    } catch (e) {
    }
    setStandalone(alone);
    var ua = String(window.navigator.userAgent || "");
    setIsIos(/iphone|ipad|ipod/i.test(ua));
    var handler = function(e) {
      e.preventDefault();
      setDeferred(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return function() {
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, []);
  var alreadyInstalledToast = function() {
    toast.success(T("التطبيق مثبت عندك بالفعل ✅", "The app is already installed ✅"), {
      description: T("افتح المنصة من أيقونة التطبيق على شاشتك", "Open the platform from the app icon on your screen")
    });
  };
  var install = async function() {
    var ev = deferred;
    if (!ev) {
      try {
        ev = await waitForInstallPrompt(3e3);
      } catch (e) {
        ev = null;
      }
    }
    if (ev) {
      try {
        toast.info(T("تثبيت التطبيق — بنفتحلك نافذة التثبيت…", "Installing the app — opening the install window…"), {
          description: T("دوس تثبيت / Install وأيقونة التطبيق هتنزل على شاشتك", "Tap Install and the app icon will be added to your screen")
        });
        await ev.prompt();
        var choice = await ev.userChoice;
        if (choice.outcome === "accepted") {
          toast.success(T("تم تثبيت التطبيق بنجاح 🎉", "App installed successfully 🎉"), {
            description: T("افتح المنصة من أيقونة التطبيق — شاشة كاملة من غير متصفح", "Open the platform from the app icon — full screen, no browser")
          });
        }
      } catch (e) {
      }
      return;
    }
    try {
      var nav = window.navigator;
      if (typeof nav.getInstalledRelatedApps === "function") {
        var related = await nav.getInstalledRelatedApps();
        if (related && related.length > 0) {
          alreadyInstalledToast();
          return;
        }
      }
    } catch (e) {
    }
    if (standalone) {
      alreadyInstalledToast();
      return;
    }
    setShowHint(true);
  };
  return { isIos, standalone, showHint, setShowHint, install };
}
function InstallHintModal({ isIos, onClose }) {
  var T = useT();
  return <div className="fixed inset-0 z-[95] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card w-full max-w-sm rounded-2xl border shadow-2xl p-5 space-y-3" onClick={function(e) {
    e.stopPropagation();
  }}>
        <div className="flex items-center justify-between">
          <p className="font-bold text-sm">{T("تثبيت التطبيق", "Install the App")}</p>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label={T("إغلاق", "Close")}><X className="h-4 w-4" /></button>
        </div>
        {isIos ? <ol className="text-sm space-y-2 text-muted-foreground list-decimal pr-5">
            <li>{T("افتح المنصة في Safari (لو فاتحها من كروم افتحها في Safari)", "Open the platform in Safari (if you are using Chrome, switch to Safari)")}</li>
            <li>{T("دوس على زرار المشاركة", "Tap the Share button")} <span className="font-bold text-foreground">⬆️</span> {T("تحت في النص", "at the bottom middle")}</li>
            <li>{T("انزل تحت ودوس", "Scroll down and tap")} <span className="font-bold text-foreground">{T("إضافة إلى الشاشة الرئيسية", "Add to Home Screen")}</span></li>
            <li>{T("دوس", "Tap")} <span className="font-bold text-foreground">{T("إضافة", "Add")}</span> — {T("والتطبيق هيظهر على شاشة الموبايل", "and the app will appear on your home screen")}</li>
          </ol> : <ol className="text-sm space-y-2 text-muted-foreground list-decimal pr-5">
            <li>{T("دوس على قائمة المتصفح", "Open the browser menu")} <span className="font-bold text-foreground">⋮</span> {T("فوق جنب العنوان", "next to the address bar")}</li>
            <li>{T("اختار", "Choose")} <span className="font-bold text-foreground">{T("تثبيت التطبيق", "Install app")}</span> {T("أو", "or")} <span className="font-bold text-foreground">{T("إضافة إلى الشاشة الرئيسية", "Add to Home Screen")}</span></li>
            <li>{T("دوس", "Tap")} <span className="font-bold text-foreground">{T("تثبيت", "Install")}</span> — {T("والتطبيق هيظهر على شاشة الموبايل", "and the app will appear on your home screen")}</li>
          </ol>}
        <p className="text-[11px] text-muted-foreground">{T("بعد التثبيت افتح المنصة من أيقونة التطبيق مباشرة — شاشة كاملة من غير متصفح", "After installing, open the platform directly from the app icon — full screen, no browser")}</p>
      </div>
    </div>;
}
export function InstallPwaButton({ variant = "default", size, className = "", label }) {
  var pwa = usePwaInstall();
  var T = useT();
  var finalLabel = label !== void 0 && label !== null && label !== "" ? label : T("التطبيق", "App");
  return <>
      <Button variant={variant} size={size} className={className} onClick={pwa.install} aria-label={T("ثبّت المنصة كتطبيق على جهازك", "Install the platform as an app on your device")}>
        <Smartphone className="h-4 w-4 ml-1.5" />
        <span>{finalLabel}</span>
      </Button>
      {pwa.showHint && <InstallHintModal isIos={pwa.isIos} onClose={function() {
    pwa.setShowHint(false);
  }} />}
    </>;
}
export function FloatingInstallButton() {
  var pwa = usePwaInstall();
  var T = useT();
  return <>
      <button
    onClick={pwa.install}
    aria-label={T("ثبّت المنصة كتطبيق على جهازك", "Install the platform as an app on your device")}
    className="fixed z-[90] left-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] flex items-center gap-2 rounded-full bg-primary text-primary-foreground shadow-xl border border-primary/30 pl-4 pr-3.5 min-h-[44px] font-bold text-sm hover:shadow-2xl hover:scale-[1.04] active:scale-95 transition-all"
  >
        <Download className="h-4 w-4 animate-pulse" />
        {T("ثبّت التطبيق", "Install App")}
      </button>
      {pwa.showHint && <InstallHintModal isIos={pwa.isIos} onClose={function() {
    pwa.setShowHint(false);
  }} />}
    </>;
}

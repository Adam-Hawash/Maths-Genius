"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { motion, AnimatePresence } from "framer-motion";
var MAX_AUTO_SUBMIT_STRIKES = 4;
var PENALTY_FREE_STRIKES = 2;
export var PICKER_OPEN_EVENT = "mg-picker-open";
export var PICKER_CLOSE_EVENT = "mg-picker-close";
export function useAntiCheat(opts) {
  var active = !!opts.active;
  var [strikes, setStrikes] = useState(0);
  var [warningOpen, setWarningOpen] = useState(false);
  var strikesRef = useRef(0);
  var lastStrikeAtRef = useRef(0);
  var giveUpFiredRef = useRef(false);
  var suspendedRef = useRef(0);
  var optsRef = useRef(opts);
  optsRef.current = opts;
  useEffect(function() {
    if (!active) {
      setWarningOpen(false);
    }
  }, [active]);
  var registerDeparture = useCallback(function() {
    var o = optsRef.current;
    if (!o.active) return;
    if (suspendedRef.current > 0) return;
    var now = Date.now();
    if (now - lastStrikeAtRef.current < 800) return;
    lastStrikeAtRef.current = now;
    strikesRef.current = strikesRef.current + 1;
    var s = strikesRef.current;
    setStrikes(s);
    setWarningOpen(true);
    try {
      var kind = optsRef.current.kind === "hw" ? "hw" : "exam";
      if (s === 1) {
        if (kind === "hw") toast("رايح فين يا بطل؟ 😅 رجوع كمّل واجبك — إحنا معاك!", { duration: 5e3 });
        else toast("رايح فين يا بطل؟ 😅 رجوع كمل امتحانك — إحنا معاك!", { duration: 5e3 });
      } else if (s === 2) toast.warning("تاني مرة! ⚠️ خد بالك — أي مغادرة بعد كده فيها خصم نقاط.", { duration: 5e3 });
      else if (s === 3) {
        if (kind === "hw") toast.error("⚠️ خصم نقاط! كل مغادرة بعد كده = −5 درجات. ماتبقاش غبي وانت جاي واجب 😤", { duration: 6e3 });
        else toast.error("⚠️ خصم نقاط! كل مغادرة بعد كده = −5 درجات. ماتبقاش غبي وانت جاي امتحان 😤", { duration: 6e3 });
      }
    } catch (e) {
    }
    if (o.onStrike) {
      try {
        o.onStrike(s);
      } catch (e) {
      }
    }
    if (s >= MAX_AUTO_SUBMIT_STRIKES && !giveUpFiredRef.current) {
      giveUpFiredRef.current = true;
      if (o.onGiveUp) {
        try {
          o.onGiveUp();
        } catch (e) {
        }
      }
    }
  }, []);
  useEffect(function() {
    if (!active) return;
    var onVis = function() {
      if (document.visibilityState === "hidden") registerDeparture();
    };
    document.addEventListener("visibilitychange", onVis);
    return function() {
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [active, registerDeparture]);
  useEffect(function() {
    if (!active) return;
    var onPickerOpen = function() {
      suspendedRef.current = suspendedRef.current + 1;
      var done = false;
      var finish = function() {
        if (done) return;
        done = true;
        window.removeEventListener("focus", onBack);
        document.removeEventListener("visibilitychange", onVisBack);
        clearTimeout(safety);
        suspendedRef.current = Math.max(0, suspendedRef.current - 1);
        lastStrikeAtRef.current = 0;
      };
      var onBack = function() {
        setTimeout(finish, 600);
      };
      var onVisBack = function() {
        if (document.visibilityState === "visible") setTimeout(finish, 600);
      };
      var onCloseEvt = function() {
        setTimeout(finish, 600);
      };
      var safety = setTimeout(finish, 5 * 60 * 1e3);
      window.addEventListener("focus", onBack);
      document.addEventListener("visibilitychange", onVisBack);
      document.addEventListener(PICKER_CLOSE_EVENT, onCloseEvt);
    };
    document.addEventListener(PICKER_OPEN_EVENT, onPickerOpen);
    var onDocClick = function(e) {
      try {
        var t = e && e.target;
        if (t && t.tagName === "INPUT" && t.type === "file") onPickerOpen();
      } catch (err) {
      }
    };
    document.addEventListener("click", onDocClick, true);
    return function() {
      document.removeEventListener(PICKER_OPEN_EVENT, onPickerOpen);
      document.removeEventListener("click", onDocClick, true);
    };
  }, [active]);
  var dismissWarning = useCallback(function() {
    setWarningOpen(false);
  }, []);
  return {
    strikes,
    maxStrikes: MAX_AUTO_SUBMIT_STRIKES,
    penaltyFreeStrikes: PENALTY_FREE_STRIKES,
    penaltyPoints: Math.max(0, strikes - PENALTY_FREE_STRIKES) * 5,
    warningOpen,
    dismissWarning,
    reset: function() {
      strikesRef.current = 0;
      giveUpFiredRef.current = false;
      setStrikes(0);
      setWarningOpen(false);
    },
    /* (2026-و73) تعليق/فك يدوي — متاح لأي UI رفع ملفات جاي */
    suspend: function() {
      suspendedRef.current = suspendedRef.current + 1;
    },
    resume: function() {
      suspendedRef.current = Math.max(0, suspendedRef.current - 1);
      lastStrikeAtRef.current = 0;
    }
  };
}
export function AntiCheatModal({ open, strikes, studentName, kindLabel, onDismiss }) {
  var first = strikes <= 1;
  var kind = kindLabel || "الامتحان";
  var isHw = kind === "الواجب";
  var yourThing = isHw ? "واجبك" : "امتحانك";
  var theThing = isHw ? "الواجب" : "الامتحان";
  return <AnimatePresence>
      {open && <motion.div
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
    dir="rtl"
  >
          <motion.div
    initial={{ scale: 0.85, y: 24 }}
    animate={{ scale: 1, y: 0 }}
    exit={{ scale: 0.9, opacity: 0 }}
    transition={{ type: "spring", stiffness: 320, damping: 24 }}
    className={`w-full max-w-sm rounded-2xl border-2 p-6 text-center shadow-2xl ${first ? "bg-card border-amber-400" : "bg-card border-rose-400"}`}
  >
            <div className="text-5xl mb-3">{first ? "👀" : "⚠️"}</div>
            <h3 className={`text-xl font-black mb-2 ${first ? "text-amber-600" : "text-rose-600"}`}>
              {first ? "رايح فين يا بطل؟" : "بالتالي بجد!"}
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed mb-4">
              {first ? "سيبت " + kind + " لحظة! " + (studentName ? "يا " + studentName : "يا صاحبي") + " — كمّل " + yourThing + "، محدش بيسيب " + kind + " في النص 😅" : "دي المغادرة رقم " + strikes + ". لو عدّيت 4 مغادرات " + kind + " هيتسلم لوحده، وكل مغادرة بعد التانية بتفصلك 5 درجات!"}
            </p>
            <div className="flex items-center justify-center gap-1.5 mb-4">
              {[1, 2, 3, 4].map(function(n) {
    return <span key={n} className={`h-2.5 w-2.5 rounded-full ${n <= strikes ? "bg-rose-500" : "bg-muted"}`} />;
  })}
            </div>
            <Button onClick={onDismiss} className="w-full h-12 text-base font-bold">
              رجعت أكمل {theThing} 💪
            </Button>
          </motion.div>
        </motion.div>}
    </AnimatePresence>;
}
export function AntiCheatBadge({ strikes, maxStrikes }) {
  if (strikes <= 0) return null;
  return <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/40 px-2.5 py-1 text-[11px] font-bold text-rose-600 dark:text-rose-400" title="مخالفات مغادرة الامتحان">
      👁 {strikes}/{maxStrikes}
    </span>;
}
export function notifyPickerOpen() {
  try {
    document.dispatchEvent(new CustomEvent(PICKER_OPEN_EVENT));
  } catch (e) {
  }
}
export function notifyPickerClose() {
  try {
    document.dispatchEvent(new CustomEvent(PICKER_CLOSE_EVENT));
  } catch (e) {
  }
}

import { create } from "zustand";
import { normalizeGrade as canonicalGradeName } from "@/lib/grade-names";
export const GRADES = [
  "رابعة ابتدائي",
  "خمسة ابتدائي",
  "الصف السادس الابتدائي",
  "أولى إعدادي",
  "تانية إعدادي",
  "تالتة إعدادي",
  "أولى بكالوريا"
];
export const GRADE_SHORT_NAMES = {
  "رابعة ابتدائي": "G4",
  "خمسة ابتدائي": "G5",
  "الصف السادس الابتدائي": "G6",
  "أولى إعدادي": "1",
  "تانية إعدادي": "2",
  "تالتة إعدادي": "3",
  "أولى بكالوريا": "1B"
};
export const GRADES_EN = [
  { ar: "رابعة ابتدائي", en: "Grade 4", icon: "G4" },
  { ar: "خمسة ابتدائي", en: "Grade 5", icon: "G5" },
  { ar: "الصف السادس الابتدائي", en: "Grade 6", icon: "G6" },
  { ar: "أولى إعدادي", en: "Prep 1", icon: "1" },
  { ar: "تانية إعدادي", en: "Prep 2", icon: "2" },
  { ar: "تالتة إعدادي", en: "Prep 3", icon: "3" },
  { ar: "أولى بكالوريا", en: "1 Bac", icon: "1B" }
];
export const DEFAULT_GRADES = [
  /* (و72) رابعة وخمسة ابتدائي — طلب المستر حرفيًا: «رابعة ابتدائي / Grade 4
     وخمسة ابتدائي / Grade 5» — قبل السادس الابتدائي (الترتيب المدرسي) */
  { ar: "رابعة ابتدائي", en: "Grade 4", emoji: "4️⃣", short: "G4" },
  { ar: "خمسة ابتدائي", en: "Grade 5", emoji: "5️⃣", short: "G5" },
  { ar: "الصف السادس الابتدائي", en: "Grade 6", emoji: "6️⃣", short: "G6" },
  { ar: "أولى إعدادي", en: "Prep 1", emoji: "1️⃣", short: "1" },
  { ar: "تانية إعدادي", en: "Prep 2", emoji: "2️⃣", short: "2" },
  { ar: "تالتة إعدادي", en: "Prep 3", emoji: "3️⃣", short: "3" },
  { ar: "أولى بكالوريا", en: "1 Bac", emoji: "🅱️", short: "1B" }
];
export function gradesFromConfig(siteConfig) {
  try {
    var raw = siteConfig ? siteConfig.grades_data : null;
    if (typeof raw === "string" && raw.trim() !== "") {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        var items = [];
        for (var i = 0; i < parsed.length; i++) {
          var g = parsed[i] || {};
          items.push({
            ar: typeof g.ar === "string" ? g.ar : "",
            en: typeof g.en === "string" ? g.en : "",
            emoji: typeof g.emoji === "string" ? g.emoji : "",
            short: typeof g.short === "string" ? g.short : typeof g.en === "string" && g.en ? g.en : typeof g.ar === "string" ? g.ar : ""
          });
        }
        var hasAny = false;
        for (var j = 0; j < items.length; j++) {
          if (items[j].ar.trim() !== "") {
            hasAny = true;
            break;
          }
        }
        if (hasAny) {
          var uniSeen = {};
          var unified = [];
          for (var ui = 0; ui < items.length; ui++) {
            var uAr = (items[ui].ar || "").trim();
            if (!uAr) continue;
            var uCanon = canonicalGradeName(uAr) || uAr;
            if (uniSeen[uCanon]) {
              for (var um = 0; um < unified.length; um++) {
                if ((canonicalGradeName(unified[um].ar) || unified[um].ar) === uCanon) {
                  if (!String(unified[um].en || "").trim() && String(items[ui].en || "").trim()) unified[um].en = items[ui].en;
                  if (!String(unified[um].emoji || "").trim() && String(items[ui].emoji || "").trim()) unified[um].emoji = items[ui].emoji;
                  if (!String(unified[um].short || "").trim() && String(items[ui].short || "").trim()) unified[um].short = items[ui].short;
                  break;
                }
              }
              continue;
            }
            uniSeen[uCanon] = true;
            unified.push({ ar: uCanon, en: items[ui].en, emoji: items[ui].emoji, short: items[ui].short });
          }
          return unified;
        }
      }
    }
  } catch (e) {
  }
  return DEFAULT_GRADES;
}
export const useAppStore = create((set) => ({
  currentView: "landing",
  setView: (view) => set({ currentView: view }),
  currentStudent: null,
  setCurrentStudent: (student) => {
    try {
      if (typeof window !== "undefined") {
        if (student) localStorage.setItem("mg_student", JSON.stringify(student));
        else localStorage.removeItem("mg_student");
      }
    } catch (e) {
    }
    set({ currentStudent: student });
  },
  currentAdmin: null,
  setCurrentAdmin: (admin) => set({ currentAdmin: admin }),
  currentParent: null,
  setCurrentParent: (parent) => {
    try {
      if (typeof window !== "undefined") {
        if (parent) localStorage.setItem("mg_parent", JSON.stringify(parent));
        else localStorage.removeItem("mg_parent");
      }
    } catch (e) {
    }
    set({ currentParent: parent });
  },
  isAdminLoggedIn: false,
  setAdminLoggedIn: (v) => set({ isAdminLoggedIn: v }),
  showStudentLogin: false,
  setShowStudentLogin: (v) => set({ showStudentLogin: v }),
  showStudentRegister: false,
  setShowStudentRegister: (v) => set({ showStudentRegister: v }),
  showAdminLogin: false,
  setShowAdminLogin: (v) => set({ showAdminLogin: v }),
  adminTab: "students",
  setAdminTab: (tab) => set({ adminTab: tab }),
  studentTab: "videos",
  setStudentTab: (tab) => set({ studentTab: tab }),
  siteConfig: {},
  setSiteConfig: (config) => set({ siteConfig: config }),
  configLoaded: false,
  setConfigLoaded: (v) => set({ configLoaded: v }),
  socialLinks: {
    social_facebook: "",
    social_whatsapp_channel: "",
    social_instagram: "",
    social_youtube: ""
  },
  setSocialLinks: (links) => set({ socialLinks: links }),
  stats: null,
  setStats: (stats) => set({ stats }),
  galleryImages: [],
  setGalleryImages: (images) => set({ galleryImages: images }),
  pendingPaymentVideo: null,
  setPendingPaymentVideo: (v) => set({ pendingPaymentVideo: v }),
  logout: () => {
    /* التحصين v3: مسح كوكي الجلسة الموقعة من السيرفر مع الخروج */
    try {
      fetch("/api/students/logout", { method: "POST" }).catch(function () {});
    } catch (e) {}
    try {
      localStorage.removeItem("mg_student");
      localStorage.removeItem("mg_parent");
      localStorage.removeItem("mg_admin");
    } catch (e) {}
    set({
      currentStudent: null,
      currentParent: null,
      currentAdmin: null,
      isAdminLoggedIn: false,
      currentView: "landing",
      adminTab: "students",
      studentTab: "videos",
      showStudentLogin: false,
      showStudentRegister: false,
      showAdminLogin: false,
      pendingPaymentVideo: null
    });
  }
}));

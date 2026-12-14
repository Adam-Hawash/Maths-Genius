// @ts-nocheck
/* خروج الطالب — بيمسح كوكي الجلسة الموقعة من السيرفر.
   الواجهة بتناديها مع مسح localStorage. */
import { NextResponse } from "next/server";
import { STUDENT_COOKIE, PARENT_COOKIE } from "@/lib/student-session";

export async function POST() {
  try {
    var res = NextResponse.json({ ok: true });
    var clear = function (name) {
      res.cookies.set({ name: name, value: "", httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
    };
    clear(STUDENT_COOKIE);
    clear(PARENT_COOKIE);
    return res;
  } catch (e) {
    return NextResponse.json({ ok: true });
  }
}

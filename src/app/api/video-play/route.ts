import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
export async function GET() {
  return NextResponse.json(
    {
      error: "بوابة التشغيل دي اتقفلت نهائيًا — التشغيل بيتم عن طريق تذكرة آمنة من /api/video-ticket",
      gone: true
    },
    { status: 410 }
  );
}
export async function POST() {
  return NextResponse.json({ error: "بوابة التشغيل دي اتقفلت نهائيًا", gone: true }, { status: 410 });
}

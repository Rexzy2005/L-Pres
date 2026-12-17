import { NextRequest, NextResponse } from "next/server";
import { farmerPreviewEnabled } from "@/lib/farmer-preview-config";

export function middleware(request:NextRequest) {
  if(process.env.NEXT_PUBLIC_ILMS_LIVE==="true"||!farmerPreviewEnabled()) return NextResponse.next();
  const host=request.headers.get("host")?.toLowerCase();
  const target=request.nextUrl.clone();
  // Only accept the known preview domain suffix or the disposable CI origin.
  if(process.env.VERCEL==="1" && host && /^[a-z0-9-]+\.vercel\.app$/.test(host)){
    target.protocol="https:";
    target.port="";
    target.hostname=host;
  } else if(process.env.LPRES_CI_PILOT==="1" && host==="127.0.0.1:3011"){
    target.protocol="http:";
    target.hostname="127.0.0.1";
    target.port="3011";
  }
  if(target.pathname==="/register") target.searchParams.set("mode","register");
  target.pathname="/farmer-preview";
  return NextResponse.redirect(target);

}

export const config={matcher:["/login","/register","/onboarding","/workspace","/workspace/livestock","/workspace/records"]};

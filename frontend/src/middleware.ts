import { NextRequest, NextResponse } from "next/server";
import { farmerPreviewEnabled } from "@/lib/farmer-preview-config";

export function middleware(request:NextRequest) {
  if(!farmerPreviewEnabled()) return NextResponse.next();
  const target=request.nextUrl.clone();
  if(target.pathname==="/register") target.searchParams.set("mode","register");
  target.pathname="/farmer-preview";
  return NextResponse.redirect(target);
}

export const config={matcher:["/login","/register","/onboarding","/workspace","/workspace/livestock","/workspace/records"]};

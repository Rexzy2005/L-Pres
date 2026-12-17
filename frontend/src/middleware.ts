import { NextRequest, NextResponse } from "next/server";
import { farmerPreviewEnabled } from "@/lib/farmer-preview-config";

export function middleware(request:NextRequest) {
  if(!farmerPreviewEnabled()) return NextResponse.next();
  // An origin-relative redirect preserves the incoming preview hostname.
  // The framework's internal origin can differ from the browser-visible origin.
  const location=request.nextUrl.pathname==="/register"?"/farmer-preview?mode=register":"/farmer-preview";
  return new NextResponse(null,{status:307,headers:{Location:location,"Cache-Control":"no-store"}});

}

export const config={matcher:["/login","/register","/onboarding","/workspace","/workspace/livestock","/workspace/records"]};

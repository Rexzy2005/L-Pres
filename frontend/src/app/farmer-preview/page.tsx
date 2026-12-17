import { notFound } from "next/navigation";
import { farmerPreviewEnabled } from "@/lib/farmer-preview-config";
import { FarmerPreview } from "./farmer-preview";

export const dynamic = "force-dynamic";

export default function FarmerPreviewPage({ searchParams }: {searchParams: {mode?:string}}) {
  if(!farmerPreviewEnabled()) notFound();
  return <FarmerPreview initialRegister={searchParams.mode==="register"}/>;
}

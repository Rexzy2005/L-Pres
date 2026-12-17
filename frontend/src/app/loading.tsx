import { LPRES_NAME,LPRES_SUBTITLE } from "@/components/brand/lpres-brand";

export default function Loading() {
 return <main className="jari-loader" role="status" aria-label="Loading L-PRES">
  <div className="jari-loader__word" aria-hidden="true">
   <span className="jari-loader__j">{LPRES_NAME[0]}</span>
   <span className="jari-loader__rest">{LPRES_NAME.slice(1)}</span>
  </div>
  <p className="jari-loader__caption" aria-hidden="true">{LPRES_SUBTITLE}</p>
  <div className="jari-loader__track" aria-hidden="true"><span /></div>
 </main>;
}

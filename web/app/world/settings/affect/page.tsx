import {cookies} from "next/headers";
import {redirect} from "next/navigation";
import {hasBetterAuthOwnerSession} from "../../../../lib/nimo-auth";
import {hasLegacyOwnerSession} from "../../../../lib/world-owner-session";
import "../../world.css";
export const dynamic="force-dynamic";
type PAD={pleasure:number;arousal:number;dominance:number};
type Row={event_id:number;observed_at:number;action:string;status:string;state:{affect:PAD}|null;appraisal:{scores:Record<string,number|null>;explanation:Record<string,string>}|null;error:string|null};
type History={enabled:boolean;charged:number;limit:number;cursor?:{stopped:number};rows:Row[]};
async function load():Promise<History|null>{
 const url=process.env.WORLD_WORKER_URL,secret=process.env.WORLD_INTERNAL_SECRET;
 if(!url||!secret)return null;
 try{const response=await fetch(url.replace(/\/$/,"")+"/affect/shadow",{headers:{Authorization:"Bearer "+secret},cache:"no-store",signal:AbortSignal.timeout(10000)});
 if(!response.ok)return null;return await response.json() as History;}catch{return null;}
}
export default async function AffectPage(){
 const request={cookies:await cookies()};
 const [owner,legacy]=await Promise.all([hasBetterAuthOwnerSession(request),hasLegacyOwnerSession(request)]);
 if(!owner&&!legacy)redirect("/login");
 const data=await load(),rows=data?.rows??[],series=rows.filter(r=>r.state).reverse(),latest=series.at(-1);
 const axes=["pleasure","arousal","dominance"] as const,colors=["#58977c","#cb9253","#8798cf"];
 return <main className="world-page"><p className="eyebrow">Nimo · administrator</p><h1>Emotional history</h1><p className="lead">Experimental shadow appraisals. These measurements do not influence Nimo’s decisions.</p>
 {!data?<p>Shadow telemetry unavailable.</p>:!data.enabled?<p>Shadow engine disabled.</p>:<>
 <section className="world-card"><h2>{data.cursor?.stopped?"Safety stop":"Shadow observation"}</h2><p>UTC daily spend: £{(data.charged/1000000).toFixed(4)} / £{(data.limit/1000000).toFixed(2)}</p>
 <p>Latest {rows.length} recorded appraisals · {rows.filter(r=>r.status==="applied").length} applied</p>
 {latest?.state&&<p>{axes.map(a=>a+" "+latest.state!.affect[a].toFixed(2)).join(" · ")}</p>}
 {series.length>0&&<svg viewBox="0 0 640 220" width="100%" role="img" aria-label="Emotional history from minus one to plus one"><line x1="40" y1="100" x2="620" y2="100" stroke="currentColor" opacity=".3"/>{[-1,0,1].map(v=><text key={v} x="6" y={105-v*80} fontSize="12" fill="currentColor">{v}</text>)}{axes.map((a,i)=><polyline key={a} fill="none" stroke={colors[i]} strokeWidth="2" points={series.map((r,j)=>[40+580*j/Math.max(1,series.length-1),100-80*r.state!.affect[a]].join(",")).join(" ")}/>)}{axes.map((a,i)=><text key={a} x={40+i*180} y="210" fill={colors[i]} fontSize="13">{a}</text>)}</svg>}
 </section><section className="world-card"><h2>Experience log</h2>{rows.length===0?<p>No appraisals recorded yet.</p>:rows.slice(0,50).map(r=><details key={r.event_id}><summary>{new Date(r.observed_at).toISOString().slice(0,16).replace("T"," ")} UTC · {r.action} · {r.status}</summary>{r.error&&<p>{r.error}</p>}{r.appraisal&&Object.entries(r.appraisal.scores).map(([k,v])=><p key={k}><strong>{k}: {v===null?"unknown":v.toFixed(2)}</strong> — {r.appraisal!.explanation[k]}</p>)}</details>)}</section></>}
 <p><a href="/world/settings">Back to settings</a></p></main>;
}

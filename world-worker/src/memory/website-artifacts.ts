import type {Env} from "../bindings";
import type {Project} from "../projects";

export const websiteMemoryEnabled=(env:Pick<Env,"WEBSITE_ARTIFACT_MEMORY_ENABLED">)=>env.WEBSITE_ARTIFACT_MEMORY_ENABLED==="true";
export const websiteStableGoalsEnabled=(env:Pick<Env,"WEBSITE_STABLE_GOALS_ENABLED">)=>env.WEBSITE_STABLE_GOALS_ENABLED==="true";
type FocusProject=Pick<Project,"id"|"title"|"objective"|"status">&{next_step:string|null};
type FocusEvent={kind:string;action:string|null;content:string};
export type ArtifactFocus={text:string[];projects:FocusProject[]};
export type ArtifactProfile={purpose?:string;intention?:string;relatedProjectId?:number};
type ProfileRow={slug:string;purpose:string|null;creation_intention:string|null;related_project_id:number|null};
export type WebsiteRecall={id:string;stage:string;hasPriorRelease:boolean;purpose?:string;relatedProjectId?:number};
const stop=new Set("about after again also an and are as at be before build by can change check choose create do edit for from get go have help how i improve in into is it make my new next of on one or our own page project site some that the their them then there these they this to tool update use using want was way we web website what when where which will with work would write you your".split(" "));
const rawWords=(text:string)=>(text.toLowerCase().match(/[a-z0-9]+/g)??[]).filter(w=>w.length>=3&&w.length<=34);
const singular=(word:string)=>word.length>4&&word.endsWith("ies")?word.slice(0,-3)+"y":word.length>3&&word.endsWith("s")&&!/(ss|us|is)$/.test(word)?word.slice(0,-1):word;
const words=(text:string)=>rawWords(text).map(singular).filter(w=>!stop.has(w));
const clean=(text:unknown,max:number)=>typeof text==="string"?text.replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,max):"";
const tokens=(text:string)=>[...new Set(rawWords(text).flatMap(w=>[w,singular(w)]))];
const samePhrase=(text:string,phrase:string)=>{const target=rawWords(phrase).join(" ");return !!target&&(" "+rawWords(text).join(" ")+" ").includes(" "+target+" ");};

/** Use only the actor's own current intent and thoughts. A planner can also
 * retrieve against unfinished projects. No visitor messages or source files. */
export function artifactFocus(goal:string|null|undefined,hourlyGoal:string|null|undefined,history:readonly FocusEvent[],projects:readonly FocusProject[],planner=false):ArtifactFocus{
 const last=history.find(e=>e.kind==="tool"||e.kind==="thought");
 const thought=last?.kind==="thought"&&(last.action==="THINK"||last.action==="WRITE_JOURNAL")?last.content:"";
 const text=[goal,hourlyGoal,thought].filter((v):v is string=>!!v).map(v=>clean(v,240));
 const active=projects.filter(p=>p.status==="active").slice(0,3);
 const related=active.filter(p=>text.some(t=>samePhrase(t,p.title)||t===p.objective||t===p.next_step));
 const selected=planner?active:related;
 return {text:[...new Set([...text,...selected.flatMap(p=>[p.title,p.next_step??p.objective].map(t=>clean(t,200)))])],projects:selected};
}

/** A relationship reflects a unique, explicit text reference made in the
 * creation intention. We do not infer a link for a merely similar topic. */
export function authoredProfile(readme:unknown,intention:string|null|undefined,projects:readonly FocusProject[]):ArtifactProfile{
 const purpose=clean(readme,180);
 const goal=clean(intention,180);
 const related=projects.filter(p=>p.status==="active"&&goal&&(samePhrase(goal,p.title)||goal===p.objective||goal===p.next_step));
 return {...(purpose?{purpose}:{}),...(goal?{intention:goal}:{}),...(related.length===1?{relatedProjectId:related[0].id}:{})};
}

export function profileStatements(db:D1Database,slug:string,profile:ArtifactProfile,prior:ProfileRow|null){
 // README describes intended purpose, not proven functionality. Preserve
 // original intention and association when revising the README.
 const purpose=profile.purpose??prior?.purpose??null;
 const intention=prior?.creation_intention??profile.intention??null;
 const project=prior?.related_project_id??profile.relatedProjectId??null;
 if(prior&&purpose===prior.purpose&&intention===prior.creation_intention&&project===prior.related_project_id)return [];
 const terms=[...new Set([slug,...tokens(slug),...tokens([purpose,intention].filter(Boolean).join(" ")).filter(w=>!stop.has(w)).slice(0,28)])];
 return [
  db.prepare("INSERT INTO website_artifact_profiles(slug,purpose,creation_intention,related_project_id) VALUES(?,?,?,?) ON CONFLICT(slug) DO UPDATE SET purpose=excluded.purpose,creation_intention=excluded.creation_intention,related_project_id=excluded.related_project_id").bind(slug,purpose,intention,project),
  db.prepare("DELETE FROM website_artifact_terms WHERE slug=?").bind(slug),
  db.prepare("INSERT OR IGNORE INTO website_artifact_terms(term,slug) SELECT value,? FROM json_each(?)").bind(slug,JSON.stringify(terms))
 ];
}
export async function prepareArtifactProfile(db:D1Database,slug:string,profile:ArtifactProfile){
 const prior=await db.prepare("SELECT * FROM website_artifact_profiles WHERE slug=?").bind(slug).first<ProfileRow>();
 return profileStatements(db,slug,profile,prior);
}
function lookupTerms(focus:ArtifactFocus){
 const source=focus.text.join(" ");
 return [...new Set(rawWords(source).flatMap(w=>stop.has(singular(w))?[]:[singular(w),w]))].slice(0,6);
}
function exactSlugs(focus:ArtifactFocus){
 const result=new Set<string>();
 for(const part of focus.text.slice(0,3)){
  const tokens=(part.toLowerCase().match(/[a-z0-9]+/g)??[]).slice(0,40);
  for(let n=2;n<=6;n++)for(let i=0;i+n<=tokens.length;i++){
   const slug=tokens.slice(i,i+n).join("-");
   if(slug.length<=34)result.add(slug);
  }
 }
 // A fixed number of primary-key probes; never scan the catalogue to find
 // a name that occurs in the focus text.
 return [...result].slice(0,240);
}
export const MAX_TERM_HITS=8;
export function artifactRecallQuery(focus:ArtifactFocus){
 const terms=lookupTerms(focus);
 const projectIds=focus.projects.map(p=>p.id).slice(0,3);
 const queries=terms.map(()=>`SELECT slug,weight FROM (SELECT slug,CASE WHEN instr(term,'-')>0 THEN 12 ELSE 1 END weight FROM website_artifact_terms WHERE term=? ORDER BY slug LIMIT ${MAX_TERM_HITS})`);
 const bindings:(string|number)[]=[...terms];
 const exact=exactSlugs(focus);
 if(exact.length){queries.push("SELECT slug,weight FROM (SELECT slug,30 weight FROM website_lifecycle WHERE slug IN (SELECT value FROM json_each(?)) ORDER BY slug LIMIT 6)");bindings.push(JSON.stringify(exact));}
 for(const id of projectIds){
  queries.push(`SELECT slug,weight FROM (SELECT slug,6 weight FROM website_artifact_profiles WHERE related_project_id=? ORDER BY slug LIMIT ${MAX_TERM_HITS})`);bindings.push(id);
 }
 if(!queries.length)return null;
 return {sql:`WITH hits AS (${queries.join(" UNION ALL ")}), ranked AS (SELECT slug,SUM(weight) score FROM hits GROUP BY slug ORDER BY score DESC,slug LIMIT 12)
 SELECT l.slug,l.stage,l.release_revision,p.purpose,p.creation_intention,p.related_project_id FROM ranked r JOIN website_lifecycle l ON l.slug=r.slug LEFT JOIN website_artifact_profiles p ON p.slug=l.slug ORDER BY r.score DESC,l.slug`,bindings};
}
export async function recallWebsiteArtifacts(env:Env,focus:ArtifactFocus):Promise<WebsiteRecall[]>{
 if(!websiteMemoryEnabled(env)||env.WEBSITE_LIFECYCLE_ENABLED!=="true"||env.WEBSITE_PROJECTS_ENABLED!=="true"||env.TERMINAL_ENABLED!=="true"||!env.WORKSHOP_WRITER||!env.ARCHIVES)return [];
 const query=artifactRecallQuery(focus);if(!query)return [];
 const {results}=await env.DB.prepare(query.sql).bind(...query.bindings).all<ProfileRow&{stage:string;release_revision:string|null}>();
 const focusWords=new Set(words(focus.text.join(" ")));
 const ranked=results.map(row=>{
  const slugWords=new Set(words(row.slug));const intentWords=new Set(words([row.purpose,row.creation_intention].filter(Boolean).join(" ")));
  const score=(focus.text.some(t=>samePhrase(t,row.slug))?30:0)+[...focusWords].reduce((sum,w)=>sum+(slugWords.has(w)?4:0)+(intentWords.has(w)?2:0),0)+(focus.projects.some(p=>p.id===row.related_project_id)?8:0);
  return {row,score};
 }).filter(r=>r.score>0).sort((a,b)=>b.score-a.score||a.row.slug.localeCompare(b.row.slug)).slice(0,3);
 return ranked.map(({row})=>({id:row.slug,stage:row.stage,hasPriorRelease:!!row.release_revision,...(row.purpose?{purpose:row.purpose.slice(0,100)}:{}),...(row.related_project_id!==null?{relatedProjectId:row.related_project_id}:{})}));
}

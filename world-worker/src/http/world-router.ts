import {plantContainerSnapshot} from "../plant-containers";
import {groundSnapshot} from "../physical-items";
import {characterAppearanceRequest} from "./character-appearance";
import {documentsEnabled,documentAction} from "../workspace/document-policy";
import {energyEnabled,finishRest,hasRestTime,restEnabled} from "../turn/rest-energy";
import {affectHistory} from "../affect/live";
import {ownerMarker,reviewMarker} from "../world/discovery-marker";
import { MAX_ACTIVE_MEMORIES, consolidatePersonalExperiences, consolidatedMemories, memoryEvidence, recentExperiences } from "../memory";
import { budgetSnapshot, memoryBudgetSnapshot } from "../api-budget";
import { cachedWorldSnapshot, saveWorldSnapshot } from "../world-snapshot-cache";
import { hungerRate, setHungerRate, validHungerRate, foodView } from "../food";
import { vendingSnapshot } from "../vending";
import { scheduledAsleep } from "../sleep-schedule";
import { recentOracle } from "../oracle";
import { latestArchiveKeys, selectedDayArchive } from "../daily-archive";
import { gardenSnapshot } from "../garden";
import { wildflowerSnapshot } from "../wildflowers";
import { requestInbox, changeRequestStatus, respondToCreatorRequest } from "../creator-requests";
import { publishedWebsites } from "../website-projects";
import { projectList } from "../projects";
import { sketchbookSnapshot, sketchbookPage, type SketchFilter } from "../sketchbook";
import { recentTrace } from "../action-trace";
import {listSocialDrafts} from "../social-drafts";
import { decisionAuditExport } from "../decision-input-audit";
import { hourlyAuditExport, hourlyIntentionView } from "../decision/live-hourly";
import { advanceJourney, journeySnapshot, pauseJourney, resumeJourney } from "../journeys";
import { publicEvents, journalPage, writtenJournalPage, type EventRow } from "../journal/events";
import { exportLedger } from "../journal/export-ledger";
import { documents } from "../workspace/documents";
import { AVAILABLE_TOOLS } from "../world/available-tools";
import {genericActionNames} from "../decision/generic-actions";
import { getPosition } from "../world/position";
import { publicWorldSnapshot } from "../world/public-snapshot";
import { getWorld, type WorldState } from "../world/read-world";
import { autonomousEnabled, manualAutonomousEnabled } from "../world/world-control";
import type { Env } from "../bindings";
import { log } from "../journal/write-event";
import { tick } from "../turn/tick";
import { agentGateway } from "./agent-mailbox";
import { json } from "./json-response";

import { utcDay as day } from "../utc-day";

function restAndEnergy(env:Env,state:WorldState,now:Date) {
  const pause=restEnabled(env)?state.restPause:undefined;
  const activeRest=pause&&hasRestTime(pause,now)?{until:pause.until,atNook:pause.atNook}:null;
  const energy=energyEnabled(env)?pause
    ?finishRest(pause,now,state.emotions.energy,true,false,false).energy:state.emotions.energy:null;
  const curiosity=env.CURIOSITY_ENABLED==="false"?null:state.emotions.curiosity??0.35;
  return {activeRest,energy,curiosity};
}
async function offlineWorldSnapshot(env:Env):Promise<Response> {
  const cached=await cachedWorldSnapshot(env.ARCHIVES);
  if(!cached)return json({error:"World database unavailable and no saved snapshot exists yet"},503);
  return json({...cached.snapshot,activeRest:null,energy:null,curiosity:null,offline:true,cachedAt:cached.capturedAt});
}

export async function routeWorldRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const publicPath = new URL(request.url).pathname;
  if (publicPath === "/agent/v1" || publicPath.startsWith("/agent/v1/")) {
    try { return await agentGateway(request, env, publicPath); }
    catch { return json({ error: "Agent mailbox unavailable" }, 503); }
  }
  if (!env.WORLD_INTERNAL_SECRET ||
      request.headers.get("Authorization") !== `Bearer ${env.WORLD_INTERNAL_SECRET}`) {
    return json({ error: "Unauthorized" }, 401);
  }
  try {
    const path = new URL(request.url).pathname;
    if(path==="/character-appearance"||path==="/character-appearance/owner")return await characterAppearanceRequest(request,env.DB,path);
    // Lightweight status poll. Historical journal, documents and observations
    // are deliberately excluded so the dashboard can update without D1 scans.
    if (path === "/journal" && request.method === "GET") {
      const params=new URL(request.url).searchParams;
      const view=params.get("view");
      if(view!==null&&view!=="writing")return json({error:"Invalid journal view"},400);
      const window=params.get("window")??"1h";
      if(!["1h","6h","24h","all"].includes(window))
        return json({error:"Invalid time range"},400);
      const rawBefore=params.get("before");
      const before=rawBefore===null?null:Number(rawBefore);
      if(rawBefore!==null && (!Number.isSafeInteger(before)||before===null||before<=0))
        return json({error:"Invalid journal cursor"},400);
      const until=params.get("until")??new Date().toISOString();
      const parsed=Date.parse(until);
      if(!Number.isFinite(parsed)||until!==new Date(parsed).toISOString()||
        parsed>Date.now()+60000 || parsed<Date.now()-90*86400000)
        return json({error:"Invalid journal anchor"},400);
      return json(view==="writing" ? await writtenJournalPage(env.DB,before,until)
        : await journalPage(env.DB,window,before,until));
    }
    if (path === "/social/drafts" && request.method === "GET") {
      const enabled=env.SOCIAL_DRAFTS_ENABLED==="true";
      return new Response(JSON.stringify({enabled,drafts:enabled?await listSocialDrafts(env.DB):[]}),{
        headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store"}
      });
    }
    if (path === "/discovery-marker") {
      if(env.DISCOVERY_MARKER_ENABLED!=="true")return json({enabled:false,proposal:null,marker:null});
      if(request.method==="GET")return json({enabled:true,...await ownerMarker(env.DB)});
      if(request.method==="POST"){
        const b=await request.json().catch(()=>null) as {id?:unknown;review?:unknown}|null;
        if(!b||typeof b.id!=="string"||!/^[a-f0-9-]{36}$/.test(b.id)||!["approve","decline"].includes(String(b.review)))
          return json({error:"Choose approve or decline for a valid proposal"},400);
        if(!await reviewMarker(env.DB,b.id,b.review==="approve",new Date()))
          return json({error:"This proposal is no longer available, or a patch now occupies that tile."},409);
        return json({enabled:true,...await ownerMarker(env.DB)});
      }
      return json({error:"Method not allowed"},405);
    }
    if (path === "/action-queue" && request.method === "GET") {
      if(env.ACTION_SEQUENCES!=="true")return json({enabled:false,remaining:[],lastPlan:null});
      const {state}=await getWorld(env.DB);
      const queue=state.actionSequence;
      const active=queue&&queue.expiresAt>Date.now()&&!scheduledAsleep(new Date());
      return json({enabled:true,remaining:active?queue.remaining.map(step=>step.name==="write_code_draft"||step.name==="ask_oracle"?{name:step.name}:step):[],lastPlan:state.lastActionPlan??null});
    }
    if (path === "/budget" && request.method === "GET") return json({...await budgetSnapshot(env.DB,new Date(),"cognition",undefined,env.STABLE_TRAVEL_PILOT==="true"),enabled:env.API_BUDGET_ENABLED==="true",memory:await memoryBudgetSnapshot(env)});
    if (path === "/affect/shadow" && request.method === "GET") return new Response(JSON.stringify(await affectHistory(env)),{headers:{"Content-Type":"application/json","Cache-Control":"private, no-store"}});
    if (path === "/experience" && request.method === "GET") {
      return json({evaluations:await recentExperiences(env.DB,60),mode:"observation_only"});
    }
    // Owner-authenticated, one-off LLM test. Never writes memories or moves
    // the production consolidation cursor.
    if (path === "/memories/consolidation/preview" && request.method === "POST") {
      const input=await request.json().catch(()=>null) as {start?:unknown}|null;
      if(typeof input?.start!=="string")return json({error:"Expected UTC hour start"},400);
      try {
        return json(await consolidatePersonalExperiences(env,new Date(),input.start));
      }catch(error){
        return json({error:error instanceof Error?error.message:"Consolidation preview failed"},400);
      }
    }
    if (path === "/memories" && request.method === "GET") {
      const entries=await consolidatedMemories(env.DB);
      const memories=await Promise.all(entries.map(async m=>({...m,evidence:await memoryEvidence(env.DB,m.id)})));
      return json({memories,limit:MAX_ACTIVE_MEMORIES});
    }
    if (path === "/requests" && request.method === "GET") return json(await requestInbox(env.DB));
    if (path === "/requests/status" && request.method === "POST") {
      const input=await request.json() as {id?:unknown;status?:unknown};
      try{return json(await changeRequestStatus(env.DB,Number(input.id),String(input.status)));}
      catch(e){return json({error:e instanceof Error?e.message:"Invalid status"},400);}
    }
    if (path === "/requests/respond" && request.method === "POST") {
      const input=await request.json().catch(()=>null) as
        {id?:unknown;status?:unknown;message?:unknown;idempotencyKey?:unknown}|null;
      if(!input || typeof input.id!=="number" || typeof input.status!=="string" ||
        typeof input.message!=="string" || typeof input.idempotencyKey!=="string")
        return json({error:"Invalid request response"},400);
      try{return json(await respondToCreatorRequest(env.DB,input.id,input.status,input.message,input.idempotencyKey));}
      catch(e){return json({error:e instanceof Error?e.message:"Cannot send reply"},400);}
    }
    if (path === "/websites" && request.method === "GET") {
      try {
        return new Response(JSON.stringify(await publishedWebsites(env)),{
          headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store"}
        });
      }catch{return json({error:"Website catalogue unavailable"},503);}
    }
    if (path === "/projects" && request.method === "GET") return json({projects:await projectList(env.DB)});
    if (path === "/oracle/quota" && request.method === "GET") {
      const today=day(new Date());
      const row=await env.DB.prepare(
        "SELECT COUNT(*) AS used FROM oracle_queries WHERE asked_at >= ? AND asked_at < ? AND status != 'failed'"
      ).bind(today+"T00:00:00",new Date(Date.parse(today+"T00:00:00Z")+86400000).toISOString()).first<{used:number}>();
      const used=Math.min(3,Math.max(0,row?.used??0));
      return json({used,limit:3,remaining:3-used,resetAt:new Date(Date.parse(today+"T00:00:00Z")+86400000).toISOString()});
    }
    if (path === "/oracle" && request.method === "GET") return json({queries:await recentOracle(env.DB,50)});
     if (path === "/artworks" && request.method === "GET") {
      const params=new URL(request.url).searchParams;
      if(params.get("page")!=="1")return json(await sketchbookSnapshot(env.DB,true));
      const status=params.get("status")??"all";
      if(!["all","finished","drawing","abandoned"].includes(status))return json({error:"Invalid artwork filter"},400);
      const numberText=params.get("number")??"1";
      if(!/^[1-9][0-9]{0,5}$/.test(numberText))return json({error:"Invalid artwork page number"},400);
      return json(await sketchbookPage(env.DB,status as SketchFilter,Number(numberText),32));
    }
    if (path === "/messages" && request.method === "GET") {
      const history=await env.DB.prepare(
        "SELECT id,created_at,kind,content,action FROM events WHERE kind IN ('visitor','reply') ORDER BY id DESC LIMIT 250"
      ).all<EventRow>();
      return json({messages:history.results.reverse()});
    }
    if (path === "/hunger-rate" && request.method === "POST") {
      const body=await request.json() as {rate?:unknown};
      if(!validHungerRate(body.rate))return json({error:"Rate must be 0–2.5 in 0.1 increments"},400);
      await setHungerRate(env.DB,body.rate);
      return json({hungerRate:await hungerRate(env.DB)});
    }
    if ((path === "/snapshot/live" || path === "/snapshot/live/owner") && request.method === "GET") {
      const owner=path==="/snapshot/live/owner";
      try {
        const [world,position,journey,enabled] = await Promise.all([
          getWorld(env.DB),getPosition(env.DB),journeySnapshot(env.DB),autonomousEnabled(env.DB),
        ]);
        world.state = { ...world.state, tools: AVAILABLE_TOOLS.filter(tool=>(env.REST_ACTION_ENABLED!=="false"||tool!=="rest")&&(documentsEnabled(env)||!documentAction(tool))&&(env.WORLD_EDITING_ENABLED==="true"||tool!=="edit_wildflower_patch")) };
        delete world.state.saleQuote;
        delete world.state.pendingActionResolution;
        const hourlyIntention=owner?hourlyIntentionView(world.state.hourlyPlanning):null;
        delete world.state.hourlyPlanning;
        delete world.state.actionSequence;
        delete world.state.lastActionPlan;
        delete world.state.actionQueueStats;
        const now=new Date();
        return json({world,position,journey,...(owner?{hourlyIntention}:{}),...restAndEnergy(env,world.state,now),events:await publicEvents(env.DB,24),autonomousEnabled:enabled,manualAutonomousEnabled:await manualAutonomousEnabled(env.DB),scheduledAsleep:scheduledAsleep(new Date()),hungerRate:await hungerRate(env.DB),food:await foodView(env.DB),vending:await vendingSnapshot(env.DB),garden:await gardenSnapshot(env.DB),wildflowers:await wildflowerSnapshot(env.DB),groundItems:await groundSnapshot(env.DB),pots:await plantContainerSnapshot(env.DB),offline:false});
      } catch(error) {
        console.error("Live world unavailable; falling back to R2",error);
        return offlineWorldSnapshot(env);
      }
    }
    if (path === "/export" && request.method === "GET") {
      return json(await exportLedger(env.DB, env.OPENAI_MODEL || "gpt-6-luna"));
    }
    // Separate owner-only R2 export: no D1 scans or new writes. Collect all
    // cursor pages offline to reconstruct individual decision contexts.
    if (path === "/decision-context/export" && request.method === "GET") {
      if(!env.ARCHIVES)return json({error:"R2 archive binding unavailable"},503);
      const params=new URL(request.url).searchParams;
      const date=params.get("date")??"";
      const cursor=params.get("cursor")??undefined;
      try {return json(await decisionAuditExport(env.ARCHIVES,date,cursor));}
      catch(error){return json({error:error instanceof Error?error.message:"Decision archive unavailable"},400);}
    }
    if(path === "/hourly-pursuit/export" && request.method === "GET"){
      if(!env.ARCHIVES)return json({error:"R2 archive binding unavailable"},503);
      const params=new URL(request.url).searchParams;
      try{return json(await hourlyAuditExport(env.ARCHIVES,params.get("date")??"",params.get("cursor")??undefined));}
      catch{return json({error:"Hourly archive unavailable or invalid date"},400);}
    }
    if (path === "/archive/day" && request.method === "GET") {
      const day=new URL(request.url).searchParams.get("date")??"";
      if(!/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        !Number.isFinite(Date.parse(day+"T12:00:00.000Z")) ||
        new Date(day+"T12:00:00.000Z").toISOString().slice(0,10)!==day)
        return json({error:"Invalid archive date (YYYY-MM-DD required)"},400);
      if(day>new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()).split("/").reverse().join("-"))
        return json({error:"Cannot archive a future day"},400);
      const archive=await selectedDayArchive(env.DB,env.ARCHIVES,day);
      if(!archive)return json({error:"No recorded history exists for this date",date:day},404);
      return new Response(archive.body,{headers:{
        "Content-Type":"application/json; charset=utf-8",
        "Content-Disposition":'attachment; filename="nimo-'+day+'.json"',
        "X-Archive-Source":archive.source,
        "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff",
      }});
    }
    if (path === "/archive/latest" && request.method === "GET") {
      if(!env.ARCHIVES)return json({error:"Daily archive bucket not configured"},503);
      const keys=latestArchiveKeys(new Date());
      let key=keys[0];
      let object=await env.ARCHIVES.get(key);
      // During the first deployment or a delayed nightly run, the most
      // recent successful archive remains downloadable. Never fabricate it.
      for(const fallback of keys.slice(1)){
        if(object)break;
        const candidate=await env.ARCHIVES.get(fallback);
        if(candidate){key=fallback;object=candidate;}
      }
      if(!object)return json({error:"Latest completed UK daily archive is not available yet",key},404);
      return new Response(object.body,{headers:{
        "Content-Type":"application/json; charset=utf-8",
        "Content-Disposition":'attachment; filename="'+key.split("/").at(-1)+'"',
        "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff",
      }});
    }
    if ((path === "/snapshot" || path === "/snapshot/owner") && request.method === "GET") {
      const owner=path==="/snapshot/owner";
      try {
        const recent=await cachedWorldSnapshot(env.ARCHIVES,false);
        const age=recent?Date.now()-Date.parse(recent.capturedAt):Infinity;
        const cached=age>=0&&age<11*60_000&&recent?.snapshot.environmentMemory?recent.snapshot:undefined;
        // Owner-only projection from the same world read, before public sanitisation.
        const ownerWorld=owner?await getWorld(env.DB):undefined;
        const hourlyIntention=owner?hourlyIntentionView(ownerWorld?.state.hourlyPlanning):null;
        const snapshot=await publicWorldSnapshot(env.DB,cached,env.DISCOVERY_MARKER_ENABLED==="true",env.TERMINAL_ENABLED==="true"&&!!env.WORKSHOP_WRITER,env.REST_ACTION_ENABLED!=="false",ownerWorld,documentsEnabled(env),env.WORLD_EDITING_ENABLED==="true");
        // Only actual map reads may refresh the cache timestamp. The cron
        // refreshes slow map history every 10 min; position/events stay live.
        if(!cached)ctx.waitUntil(saveWorldSnapshot(env.ARCHIVES,snapshot));
        const publicSnapshot={...snapshot,...restAndEnergy(env,snapshot.world.state,new Date())};
        if(!owner)return json({...publicSnapshot,offline:false});
        const [workspace,traces,rate]=await Promise.all([documents(env.DB),recentTrace(env.DB),hungerRate(env.DB)]);
        return json({...publicSnapshot,documents:workspace,actionTrace:traces,hourlyIntention,availableTools:genericActionNames(AVAILABLE_TOOLS.filter(tool=>(env.REST_ACTION_ENABLED!=="false"||tool!=="rest")&&(documentsEnabled(env)||!documentAction(tool))&&(env.WORLD_EDITING_ENABLED==="true"||tool!=="edit_wildflower_patch"))),hungerRate:rate,offline:false});
      } catch(error) {
        console.error("World unavailable; falling back to R2",error);
        return offlineWorldSnapshot(env);
      }
    }
    if (path === "/control" && request.method === "POST") {
      const body = await request.json() as { enabled?: unknown };
      if (typeof body.enabled !== "boolean")
        return json({ error: "enabled must be a boolean" }, 400);
      // Separate, durable operator control; never available to the agent as a tool.
      const changedAt = new Date();
      if (!body.enabled) {
        // Freeze timed movement at its completed waypoint before sleeping.
        await advanceJourney(env.DB,changedAt);
      }
      const toggle=env.DB.prepare(
        "UPDATE world_control SET autonomous_enabled=?, updated_at=? WHERE id=1"
      ).bind(body.enabled ? 1 : 0, changedAt.toISOString());
      if(!body.enabled)await env.DB.batch([toggle,env.DB.prepare(
        "UPDATE world SET state=json_remove(state,'$.actionSequence','$.pendingActionResolution') WHERE id=1 AND (json_type(state,'$.actionSequence') IS NOT NULL OR json_type(state,'$.pendingActionResolution') IS NOT NULL)"
      )]);
      else await toggle.run();
      if (body.enabled && !scheduledAsleep(changedAt)) await resumeJourney(env.DB,changedAt);
      else await pauseJourney(env.DB,changedAt);
      await log(env.DB, "system",
        body.enabled ? "Autonomous loop enabled by owner." : "Autonomous loop paused by owner.",
        body.enabled ? "WAKE" : "SLEEP");
      return json({ ok: true, autonomousEnabled: await autonomousEnabled(env.DB), manualAutonomousEnabled:await manualAutonomousEnabled(env.DB),scheduledAsleep:scheduledAsleep(new Date()) });
    }
    if (path === "/message" && request.method === "POST") {
      const data = await request.json() as { message?: unknown };
      if (typeof data.message !== "string" || !data.message.trim() || data.message.length > 1000)
        return json({ error: "Message must be 1-1000 characters" }, 400);
      await log(env.DB, "visitor", data.message.trim(), "INTERACT");
      return json({ ok: true });
    }
    // Optional manual kick for testing: same secret, same quota and due-slot guard.
    if (path === "/tick" && request.method === "POST") return json(await tick(env));
    return json({ error: "Not found" }, 404);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "World error" }, 500);
  }
}

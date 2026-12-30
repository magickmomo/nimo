import {readFileSync} from "node:fs";

const config=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
const section=(name)=>config.match(new RegExp("^\\["+name+"\\]\\s*([\\s\\S]*?)(?=^\\[|$(?![\\s\\S]))","m"))?.[1]??"";
const triggers=section("triggers");
const cronMatches=[...triggers.matchAll(/^\s*crons\s*=\s*\[\s*"([^"]+)"\s*\]\s*$/gm)];
if(cronMatches.length!==1||cronMatches[0][1]!=="* * * * *"){
 console.error("Deployment blocked: wrangler.toml must configure [triggers] crons = [\"* * * * *\"].");
 process.exit(1);
}
if(!/^name\s*=\s*"nimo-world"\s*$/m.test(config) ||
   !/^binding\s*=\s*"DB"\s*$/m.test(config) ||
   !/^database_name\s*=\s*"nimo-world"\s*$/m.test(config) ||
   !/^database_id\s*=\s*"[0-9a-fA-F-]{36}"\s*$/m.test(config)){
 console.error("Deployment blocked: verify Worker name and D1 database binding in wrangler.toml.");
 process.exit(1);
}
console.log("Verified Nimo cron and D1 configuration before deployment.");

if(!/^API_BUDGET_ENABLED\s*=\s*"true"\s*$/m.test(section("vars"))){
 console.error("Deployment blocked: API budget must be enabled."); process.exit(1);
}

const vars=section("vars");
if(/^CREATED_TOOLS_ENABLED\s*=\s*"true"\s*$/m.test(vars)){
 const loader=/^\[\[worker_loaders\]\]\s*\n\s*binding\s*=\s*"UTILITY_LOADER"\s*$/m.test(config);
 if(!loader||!/^CREATED_TOOLS_DRY_RUN\s*=\s*"false"\s*$/m.test(vars)){
  console.error("Deployment blocked: executing created utilities requires UTILITY_LOADER and explicit dry-run disable.");
  process.exit(1);
 }
}

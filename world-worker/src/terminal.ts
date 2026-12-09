import {isByTerminal} from "../../shared/world-model/terminal";
import type {Point} from "../../shared/world-model/world-map";
import {TERMINAL_ACTION,type ActionMenu} from "./action-menu";
import type {Env} from "./bindings";

export type TerminalProject={slug:string;indexHtml:string;readme:string;stylesheet:string|null;script:string|null};
export const terminalToolDescription="Write a small static web project of your choice at Terminal. Save source privately for review; it will not run or publish. No dependencies, network requests, credentials, or personal data.";
const MAX_BYTES=12_000;
export function withTerminalAction(menu:ActionMenu,position:Point,enabled:boolean):ActionMenu {
  return enabled&&isByTerminal(position)&&menu.tools.length
    ?{...menu,tools:[...menu.tools,TERMINAL_ACTION]}:menu;
}

export function validateTerminalProject(source:Record<string,unknown>):TerminalProject {
  const {slug,indexHtml,readme,stylesheet,script}=source;
  if(typeof slug!=="string"||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)||slug.length>40
      ||typeof indexHtml!=="string"||!indexHtml.trim()||typeof readme!=="string"||!readme.trim()
      ||!(stylesheet===null||typeof stylesheet==="string")||!(script===null||typeof script==="string"))
    throw Error("Invalid Terminal project format");
  const project={slug,indexHtml,readme,stylesheet,script};
  if(new TextEncoder().encode(JSON.stringify(project)).length>MAX_BYTES)throw Error("Terminal project is too large");
  return project;
}

export async function saveTerminalProject(env:Pick<Env,"WORKSHOP_WRITER"|"TERMINAL_ENABLED">,
  position:Point,menu:ActionMenu,project:TerminalProject,now:Date){
  if(env.TERMINAL_ENABLED!=="true"||!env.WORKSHOP_WRITER||!isByTerminal(position)||
      !menu.tools.includes(TERMINAL_ACTION))throw Error("Terminal is not available here");
  const checked=validateTerminalProject(project);
  const response=await env.WORKSHOP_WRITER.fetch("https://workshop.internal/drafts",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({date:now.toISOString().slice(0,10),project:checked}),
  });
  if(!response.ok)throw Error("The private Workshop did not confirm the save");
  const saved=await response.json<{status?:string}>();
  if(saved.status!=="saved")throw Error("The private Workshop did not confirm the save");
}

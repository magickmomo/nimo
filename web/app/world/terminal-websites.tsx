"use client";

import {useEffect,useState} from "react";

type Site={slug:string;url:string};
type Catalogue={status:"loading"}|{status:"error"}|{status:"ready";sites:Site[]};

export default function TerminalWebsites(){
  const [catalogue,setCatalogue]=useState<Catalogue>({status:"loading"});
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/world/websites",{cache:"no-store",signal:controller.signal})
      .then(async response=>{
        if(!response.ok)throw Error("Catalogue unavailable");
        const data=await response.json();
        if(!Array.isArray(data.sites)||data.sites.length>20)throw Error("Invalid catalogue");
        const sites=data.sites.map((site:Site)=>{
          if(typeof site?.slug!=="string"||site.slug.length>34||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(site.slug))throw Error("Invalid site");
          return {slug:site.slug,url:"https://hello-nimo.github.io/"+site.slug+"/"};
        });
        if(!controller.signal.aborted)setCatalogue({status:"ready",sites});
      })
      .catch(()=>{if(!controller.signal.aborted)setCatalogue({status:"error"});});
    return()=>controller.abort();
  },[attempt]);
  return <section className="terminal-websites" aria-label="Nimo’s websites">
    <h3>Published websites</h3>
    {catalogue.status==="loading"?<p role="status">Checking the Workshop…</p>:
      catalogue.status==="error"?<><p role="alert">Couldn’t load Nimo’s websites.</p><button type="button" onClick={()=>{setCatalogue({status:"loading"});setAttempt(n=>n+1);}}>Try again</button></>:
      catalogue.sites.length===0?<p>No websites published yet. When Nimo releases one, it will appear here.</p>:<>
        <ul>{catalogue.sites.map(site=><li key={site.slug}>
          <a href={site.url} target="_blank" rel="noopener noreferrer">
            <strong>{site.slug.replace(/-/g," ")}</strong><span aria-hidden="true">↗</span>
            <small>{site.url.replace("https://","")}</small>
          </a>
        </li>)}</ul>
        <p>Recently published sites may still be deploying.</p>
      </>}
  </section>;
}

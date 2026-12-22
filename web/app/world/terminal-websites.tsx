"use client";

import {useEffect,useState} from "react";

type Site={slug:string;url:string};
type Catalogue={status:"loading"}|{status:"error"}|{status:"ready";sites:Site[]};

export default function TerminalWebsites(){
  const [catalogue,setCatalogue]=useState<Catalogue>({status:"ready",sites:[{slug:"nimo-pages-smoke-20261220",url:"https://hello-nimo.github.io/nimo-pages-smoke-20261220/"}]});
  const [attempt,setAttempt]=useState(0);
  // Preview fixture only; no owner data or Worker calls.
  return <section className="terminal-websites" aria-label="Nimo’s websites">
    <h3>Published websites</h3><p>Preview only: this is a sample test website, not a new Nimo release.</p>
    {catalogue.status==="loading"?<p role="status">Checking the Workshop…</p>:
      catalogue.status==="error"?<><p role="alert">Couldn’t load Nimo’s websites.</p><button type="button" onClick={()=>{setCatalogue({status:"loading"});setAttempt(n=>n+1);}}>Try again</button></>:
      catalogue.sites.length===0?<p>No websites published yet. When Nimo releases one, it will appear here.</p>:<>
        <ul>{catalogue.sites.map(site=><li key={site.slug}>
          <a href={site.url} target="_blank" rel="noopener noreferrer">
            <strong>Example website</strong><span aria-hidden="true">↗</span>
            <small>{site.url.replace("https://","")}</small>
          </a>
        </li>)}</ul>
        <p>Recently published sites may still be deploying.</p>
      </>}
  </section>;
}

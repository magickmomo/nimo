// Bounded static check for common local script and stylesheet references in
// index.html. This is not an HTML validator, dependency crawler or execution.
export function entrypointAssetIssues(source, available) {
  const names=new Set(available), issues=new Set();
  // Skip comments and raw-text bodies so examples/strings aren't treated as tags.
  const tags=source.match(/<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title)\b(?:[^>"']|"[^"]*"|'[^']*')*>(?:[\s\S]*?<\/\1\s*>|$)|<[a-z][\w:-]*\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)??[];
  for(const token of tags){
    const tag=/^<(script|link)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/i.exec(token);
    if(!tag)continue;
    const attrs=new Map();
    for(const a of tag[2].matchAll(/([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g)){
      const key=a[1].toLowerCase();
      if(!attrs.has(key))attrs.set(key,a[2]??a[3]??a[4]??"");
    }
    const script=tag[1].toLowerCase()==="script";
    if(!script&&!(attrs.get("rel")??"").toLowerCase().split(/\s+/).includes("stylesheet"))continue;
    const value=(attrs.get(script?"src":"href")??"").trim();
    // Check only simple project-relative paths supported by the Workshop.
    // Ignore URLs, fragments, root-relative paths, entities and dynamic imports.
    const path=value.split(/[?#]/,1)[0].replace(/^(?:\.\/)+/,"");
    if(!/^(?:[a-zA-Z0-9_-]+\/){0,3}[a-zA-Z0-9_-]+\.(?:js|css)$/.test(path)||path.length>100)continue;
    if(!names.has(path))issues.add("Missing local asset: "+path);
    if(issues.size>=6)break;
  }
  return [...issues];
}

// The legacy note workspace remains stored and owner-readable. This switch
// changes only what Nimo can choose and what enters his model context.
export const documentsEnabled=(env:{DOCUMENT_ACTIONS_ENABLED?:string})=>env.DOCUMENT_ACTIONS_ENABLED!=="false";
export const documentAction=(action:string|null|undefined)=>action==="write_document"||action==="read_document";
export const documentText=(value:string|null|undefined)=>typeof value==="string"&&(
  /\b(?:write_document|read_document|WRITE_OK|WRITE_ERROR)\b|\b[a-z0-9_-]+\.txt\b|\b(?:text|virtual|workspace) documents?\b|\bdocuments? (?:saved|revised|written|created|revision)\b|\b(?:documents?|workspace):|\bwriting:(?![^\s"]*journal)/i.test(value)||
  (!/\b(?:journal|object note|project note)\b/i.test(value)&&/\b(?:write|writing|wrote|update|updated|edit|edited|revise|revised|read|open|save|saved|create|created|rewrite|rewrote|revisit|refine|record)\b.{0,45}\b(?:notes?|documents?|text files?)\b/i.test(value))
);
export const documentMemory=(m:{subject?:string|null;statement?:string|null})=>documentText(m.subject)||documentText(m.statement);
export function withoutDocumentRetrieval(content:string){
  try{
    const value=JSON.parse(content);
    if(!value||typeof value!=="object")return undefined;
    if(Array.isArray(value.hits)){
      const hits=value.hits.filter((h:{source?:string;text?:string})=>{
        if(h?.source==="document")return false;
        if(h?.source==="journal")return true;
        // Existing search hits serialize the source row. Use its action and
        // content before falling back to the legacy text heuristic.
        if(h?.source==="episodic"&&typeof h.text==="string"){
          try{
            const event=JSON.parse(h.text);
            if(event.kind==="tool"&&typeof event.action==="string"&&typeof event.content==="string")
              return event.action!=="RETRIEVAL_OK"&&withoutDocumentEvents([event]).length>0;
          }catch{}
        }
        return !documentText(h?.text);
      });
      return hits.length?JSON.stringify({...(typeof value.query==="string"&&!documentText(value.query)?{query:value.query}:{}),hits}):undefined;
    }
    // A legacy read_document result has path, revision and content.
    if(typeof value.path==="string")return undefined;
  }catch{}
  return undefined;
}
export function withoutDocumentEvents<T extends {action:string|null;kind:string;content:string}>(events:readonly T[]):T[]{
  return events.flatMap(e=>{
    if(documentAction(e.action)||e.action==="WRITE_OK")return [];
    // WRITE_ERROR is also the historical catch-all for unrelated failures.
    // Keep e.g. failed inventory actions, but suppress identifiable note errors.
    if(e.action==="WRITE_ERROR"&&/^(?:WRITE FAILED: )?(?:Document\b|Workspace is full\b|Path must be a simple lowercase)/i.test(e.content))return [];
    if(e.action==="RETRIEVAL_OK"){
      const content=withoutDocumentRetrieval(e.content);
      return content?[{...e,content}]:[];
    }
    // A committed journal entry is not a legacy document, even when its prose
    // mentions a filename or a previous note. Preserve the source distinction.
    return e.kind==="visitor"||e.kind==="reply"||e.kind==="thought"&&e.action==="WRITE_JOURNAL"||!documentText(e.content)?[e]:[];
  });
}

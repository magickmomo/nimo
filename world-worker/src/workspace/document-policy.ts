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
      const hits=value.hits.filter((h:{source?:string;text?:string})=>h?.source!=="document"&&!documentText(h?.text));
      return hits.length?JSON.stringify({...(typeof value.query==="string"&&!documentText(value.query)?{query:value.query}:{}),hits}):undefined;
    }
    // A legacy read_document result has path, revision and content.
    if(typeof value.path==="string")return undefined;
  }catch{}
  return undefined;
}
export function withoutDocumentEvents<T extends {action:string|null;kind:string;content:string}>(events:readonly T[]):T[]{
  return events.flatMap(e=>{
    if(documentAction(e.action)||e.action==="WRITE_OK"||e.action==="WRITE_ERROR")return [];
    if(e.action==="RETRIEVAL_OK"){
      const content=withoutDocumentRetrieval(e.content);
      return content?[{...e,content}]:[];
    }
    return e.kind==="visitor"||e.kind==="reply"||!documentText(e.content)?[e]:[];
  });
}

const parameter="renderer";
export const gardenRendererChange="nimo:garden-renderer-change";

export function usesThreeRenderer(search:string) {
  return new URLSearchParams(search).get(parameter)==="three";
}

export function gardenRendererUrl(href:string, active:boolean) {
  const url=new URL(href);
  if(active)url.searchParams.set(parameter,"three");
  else url.searchParams.delete(parameter);
  return url.pathname+url.search+url.hash;
}

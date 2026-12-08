const parameter="renderer";
export const gardenRendererChange="nimo:garden-renderer-change";

export function usesThreeRenderer(search:string) {
  return new URLSearchParams(search).get(parameter)!=="svg";
}

export function gardenRendererUrl(href:string, active:boolean) {
  const url=new URL(href);
  if(active)url.searchParams.delete(parameter);
  else url.searchParams.set(parameter,"svg");
  return url.pathname+url.search+url.hash;
}

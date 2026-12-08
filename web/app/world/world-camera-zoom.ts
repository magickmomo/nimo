export const THREE_OPENING_ZOOM=1.16;

export function nextZoom(stops:readonly number[],zoom:number,direction:1|-1) {
  return direction===1
    ? stops.find(stop=>stop>zoom+.0001)??stops[stops.length-1]
    : [...stops].reverse().find(stop=>stop<zoom-.0001)??stops[0];
}

export function pinchCenter(center:number,startOffset:number,newOffset:number,startScale:number,newScale:number) {
  return center+startOffset/startScale-newOffset/newScale;
}

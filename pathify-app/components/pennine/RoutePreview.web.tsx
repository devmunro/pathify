import { boundsOf, bowes, entireRoute, getSelection, type Selection } from "./model";
export default function RoutePreview({ selection }: { selection: Selection }) {
  const coordinates=getSelection(selection).coordinates;
  const [[west,south],[east,north]]=boundsOf(coordinates);
  const scale=Math.min(420/Math.max((east-west)*0.57,0.01),680/Math.max(north-south,0.01));
  const centerX=(west+east)/2,centerY=(north+south)/2;
  const path=(points:typeof coordinates)=>points.map(([lon,lat],i)=>`${i===0?"M":"L"}${(240+(lon-centerX)*0.57*scale).toFixed(1)},${(370-(lat-centerY)*scale).toFixed(1)}`).join(" ");
  return <div style={{height:"100%",width:"100%",position:"relative",background:"#e0e9d7"}}>
    <svg viewBox="0 0 480 740" width="100%" height="100%" aria-label="Trail geometry preview, not a navigable map">
      <defs><pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="#cedcc9" strokeWidth="1"/></pattern></defs>
      <rect width="480" height="740" fill="url(#grid)"/>
      <path d={path(entireRoute)} fill="none" stroke="#fff" strokeWidth="7" strokeLinejoin="round"/>
      <path d={path(entireRoute)} fill="none" stroke="#27775a" strokeWidth="4" opacity={selection==="all"?1:0.3} strokeLinejoin="round"/>
      <path d={path(bowes.coordinates)} fill="none" stroke="#bf741f" strokeDasharray="5 4" strokeWidth="3"/>
      {selection!=="all"&&<path d={path(coordinates)} fill="none" stroke={selection==="bowes"?"#bf741f":"#14674c"} strokeWidth="5" strokeLinejoin="round"/>}
    </svg>
    <div style={{position:"absolute",top:12,left:12,background:"#fff",color:"#315541",fontSize:12,padding:"9px 12px",borderRadius:8,maxWidth:"65%"}}>Route preview · Mapbox token required</div>
  </div>;
}

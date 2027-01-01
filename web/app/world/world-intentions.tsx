import type {HourlyIntentionView} from "../../../shared/world-model/hourly-intention";

function statusLabel(hourly:HourlyIntentionView,clock:number) {
  switch(hourly.status){
    case "attempted":return "Choosing an intention";
    case "active":return clock>=hourly.expiresAt?"Hour elapsed": "In progress";
    case "completed":return "Completed";
    case "expired":return "Hour elapsed";
    case "deferred":return "Temporarily deferred";
    case "failed":return "No intention selected";
  }
}
const time=(ms:number)=>new Date(ms).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});

export default function WorldIntentions({goal,hourly,isOwner,offline,clock}:{
  goal?:string|null;hourly?:HourlyIntentionView|null;isOwner:boolean;offline?:boolean;clock:number;
}) {
  return <details className="world-intentions">
    <summary>Intentions</summary>
    <div className="world-intentions-content">
      {isOwner&&<section aria-label="Hourly intention">
        <h3>Hourly intention</h3>
        {hourly?<>
          <p className="world-intentions-meta">{statusLabel(hourly,clock)} · {time(hourly.startedAt)}–{time(hourly.expiresAt)}</p>
          {hourly.goal&&<p className="world-intentions-goal">{hourly.goal}</p>}
          {hourly.why&&<><h4>Why {hourly.type==="problem"?"this problem":"this interest"}?</h4><p>{hourly.why}</p></>}
          {!!hourly.successCriteria.length&&<><h4>Success criteria</h4><ul>{hourly.successCriteria.map((criterion,i)=><li key={i}>{criterion}</li>)}</ul></>}
          {hourly.firstStep&&<><h4>Suggested first step</h4><p>{hourly.firstStep}</p></>}
          {hourly.requiredEvents!==null&&hourly.requiredEvents>0&&<p className="world-intentions-meta">Verified action milestones: {hourly.matchedEvents}/{hourly.requiredEvents}</p>}
        </>:<p className="world-intentions-meta">{offline?"Unavailable offline":"No hourly intention available yet"}</p>}
      </section>}
      <section aria-label="Current goal">
        <h3>Current goal</h3>
        <p>{goal||"Not yet formed"}</p>
      </section>
    </div>
  </details>;
}

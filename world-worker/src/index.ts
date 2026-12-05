import { routeWorldRequest } from "./http/world-router";
import { scheduled } from "./scheduled";

export { tick } from "./turn/tick";

export default { scheduled, fetch: routeWorldRequest };

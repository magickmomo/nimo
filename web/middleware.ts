import {NextResponse,type NextRequest} from "next/server";
import {isHostedWorld005} from "./app/world/preview/005/preview-mode";

export function middleware(request:NextRequest) {
  if(!isHostedWorld005()) return NextResponse.next();
  const path=request.nextUrl.pathname;
  if(path==="/") return NextResponse.redirect(new URL("/world/preview/005",request.url));
  if(path==="/world/preview/005"||path==="/world/preview/005/snapshot"||
     path.startsWith("/world/preview/005/settings")||
     /^\/models\/world-005\/[a-z0-9-]+\.glb$/.test(path)||
     path.startsWith("/_next/static/")||path.startsWith("/fonts/")||path==="/favicon.ico")
    return NextResponse.next();
  // Keep the test branch scoped to its dedicated viewer and assets.
  return new NextResponse("Not available in the isolated World 005 preview.",{status:404});
}

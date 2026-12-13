#!/bin/sh
# Builds targets from the API (live load-test streams) and runs k6 in Docker.
#   VUS=300 HOLD=120s pnpm --filter @streamline/load-tests viewers
set -e
cd "$(dirname "$0")"
API="${LOAD_API_URL:-http://localhost:${API_PORT:-4000}}"
ORIGIN="${FRONTEND_URL:-http://localhost:3000}"
# k6 runs in a container: reach host services through host.docker.internal.
curl -s "$API/streams?status=LIVE&q=Load%20test&limit=50" | node -e '
  let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
    const host=u=>u.replace("localhost","host.docker.internal");
    const t=JSON.parse(s).data.streams.filter(x=>x.playbackUrl).map(x=>({streamId:x.id,playbackUrl:host(x.playbackUrl),qualities:x.qualities,api:host(process.argv[1]),origin:process.argv[2]}));
    require("fs").writeFileSync(".load-targets.json",JSON.stringify(t,null,2));
    console.log(`targets: ${t.length} live streams (${t.filter(x=>!x.qualities.includes("source")).length} with ladder)`);
  })' "$API" "$ORIGIN"
exec docker run --rm -i -v "$PWD":/scripts -w /scripts -e VUS -e HOLD -e RAMP grafana/k6 run --summary-trend-stats "avg,p(50),p(95),p(99),max" viewers.js

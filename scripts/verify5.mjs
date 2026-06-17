const P = "http://localhost:3210";
console.log("/extract ->", (await fetch(P+"/extract",{redirect:"manual"})).status);
console.log("\n=== POST /api/extract {kind:receipt, limit:10} ===");
const start = await fetch(P+"/api/extract",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind:"receipt",limit:10})});
const sd = await start.json();
if(!sd.runId){ console.log("start failed:", JSON.stringify(sd)); process.exit(1); }
console.log("runId:", sd.runId);
let r;
for(let i=0;i<120;i++){
  r = await fetch(P+"/api/runs/"+sd.runId).then(x=>x.json());
  process.stdout.write("\r  "+r.status+" "+r.processed+"/"+r.total+" ("+r.succeeded+" found)     ");
  if(["completed","failed","cancelled"].includes(r.status)) break;
  await new Promise(s=>setTimeout(s,2000));
}
console.log("\nfinal:", JSON.stringify({status:r.status,total:r.total,succeeded:r.succeeded,error:r.errorText}));
console.log("\n=== extracted receipts ===");
const res = await fetch(P+"/api/extract?kind=receipt").then(x=>x.json());
for(const row of (res.rows||[]).slice(0,10)){
  console.log("  ", JSON.stringify(row.fields), "|", (row.subject||"").slice(0,45));
}

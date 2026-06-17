const P = "http://localhost:3210";
console.log("status ->", (await fetch(P+"/api/status",{redirect:"manual"})).status);
console.log("\n=== scan via job seam (limit 15) ===");
const s = await fetch(P+"/api/scan",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({limit:15})});
const sd = await s.json();
if(!sd.runId){ console.log("FAIL:", JSON.stringify(sd)); process.exit(1); }
console.log("runId:", sd.runId);
let r;
for(let i=0;i<90;i++){
  r = await fetch(P+"/api/runs/"+sd.runId).then(x=>x.json());
  process.stdout.write("\r  "+r.status+" "+r.processed+"/"+r.total+"     ");
  if(["completed","failed","cancelled"].includes(r.status)) break;
  await new Promise(s=>setTimeout(s,2000));
}
console.log("\nfinal:", JSON.stringify({status:r.status,total:r.total,succeeded:r.succeeded,error:r.errorText}));
console.log(r.status==="completed" ? "\n✓ job seam works — local behavior unchanged" : "\n✗ regression");

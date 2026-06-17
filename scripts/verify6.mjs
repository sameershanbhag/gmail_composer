const P = "http://localhost:3210";
console.log("/extract page check ->", (await fetch(P+"/extract",{redirect:"manual"})).status);
// grab a message to draft a reply to
const list = await fetch(P+"/api/suggestions/list?limit=5").then(r=>r.json());
const row = (list.rows||[]).find(r=>r.messageId) || (list.rows||[])[0];
if(!row){ console.log("no messages to test"); process.exit(0); }
console.log("\ntarget email:", (row.subject||"").slice(0,55), "| from", row.from);
console.log("\n=== POST /api/compose/draft ===");
const t=Date.now();
const d = await fetch(P+"/api/compose/draft",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({messageId:row.messageId})}).then(r=>r.json());
console.log("("+(Date.now()-t)+"ms)");
if(d.error){ console.log("ERROR:", d.error); process.exit(1); }
console.log("subject:", d.subject);
console.log("to:", d.to);
console.log("--- draft ---");
console.log(d.draft);

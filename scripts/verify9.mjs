const P = "http://localhost:3210";
console.log("=== pages ===");
for (const path of ["/", "/settings", "/sign-in", "/sign-up"]) {
  const r = await fetch(P+path,{redirect:"manual"});
  console.log("  "+path.padEnd(10)+"-> "+r.status);
}
console.log("\n=== auth: signup + signin ===");
const email = "test"+Math.floor(Math.random()*100000)+"@example.com";
const pw = "supersecret123";
const su = await fetch(P+"/api/auth/signup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password:pw,name:"Test"})});
console.log("  signup ->", su.status, JSON.stringify(await su.json()));
const si = await fetch(P+"/api/auth/signin",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password:pw})});
console.log("  signin ->", si.status, JSON.stringify(await si.json()));
const bad = await fetch(P+"/api/auth/signin",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password:"wrong"})});
console.log("  wrong pw ->", bad.status, JSON.stringify(await bad.json()));
const dup = await fetch(P+"/api/auth/signup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password:pw})});
console.log("  dup email ->", dup.status, JSON.stringify(await dup.json()));

console.log("\n=== local mode scan still works (writes auto-scoped to 'local') ===");
const s = await fetch(P+"/api/scan",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({limit:8})});
const sd = await s.json();
let r;
for(let i=0;i<60;i++){
  r = await fetch(P+"/api/runs/"+sd.runId).then(x=>x.json());
  if(["completed","failed","cancelled"].includes(r.status)) break;
  await new Promise(s=>setTimeout(s,2000));
}
console.log("  scan ->", r.status, r.processed+"/"+r.total, r.status==="completed"?"✓ local unchanged":"✗");

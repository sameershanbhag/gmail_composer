const P = "http://localhost:3210";
// wait for ready
for (let i=0;i<60;i++){ try{ const r=await fetch(P+"/sign-in",{redirect:"manual"}); if(r.status<500){console.log("ready after",i,"s");break;} }catch{} await new Promise(s=>setTimeout(s,1000)); }

function cookieOf(res){ const c=res.headers.get("set-cookie")||""; const m=c.match(/mr_session=[^;]+/); return m?m[0]:null; }
async function signup(email){ const r=await fetch(P+"/api/auth/signup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password:"password12345"})}); return {status:r.status, cookie:cookieOf(r)}; }
async function get(path,cookie){ const r=await fetch(P+path,{headers:cookie?{cookie}:{},redirect:"manual"}); let body=null; try{body=await r.json();}catch{} return {status:r.status, body}; }
async function post(path,cookie,data){ const r=await fetch(P+path,{method:"POST",headers:{"Content-Type":"application/json",...(cookie?{cookie}:{})},body:JSON.stringify(data)}); return {status:r.status, body:await r.json().catch(()=>null)}; }

console.log("\n=== gating (no session) ===");
const home = await fetch(P+"/",{redirect:"manual"});
console.log("  GET / (anon) ->", home.status, home.headers.get("location")||"", home.status===307||home.status===302?"✓ redirected to sign-in":"");
const anon = await get("/api/rules", null);
console.log("  GET /api/rules (anon) ->", anon.status, anon.status===401?"✓ 401":"✗ LEAK");

console.log("\n=== two users ===");
const A = await signup("alice"+Date.now()+"@x.com");
const B = await signup("bob"+Date.now()+"@x.com");
console.log("  signup A ->", A.status, A.cookie?"(got cookie)":"(no cookie!)");
console.log("  signup B ->", B.status, B.cookie?"(got cookie)":"(no cookie!)");

// A creates a secret rule
const made = await post("/api/rules", A.cookie, { name:"ALICE-SECRET-RULE", conditionsJson:{match:"all",conditions:[{field:"subject",op:"contains",value:"x"}]}, actionsJson:[{category:"Marketing",action:"archive"}] });
console.log("  A creates rule ->", made.status);

const aRules = await get("/api/rules", A.cookie);
const bRules = await get("/api/rules", B.cookie);
const aHas = (aRules.body?.rules||[]).some(r=>r.name==="ALICE-SECRET-RULE");
const bHas = (bRules.body?.rules||[]).some(r=>r.name==="ALICE-SECRET-RULE");
console.log("  A sees own rules:", (aRules.body?.rules||[]).length, "incl ALICE-SECRET-RULE:", aHas);
console.log("  B sees own rules:", (bRules.body?.rules||[]).length, "incl ALICE-SECRET-RULE:", bHas);
console.log("\n=== RESULT ===");
console.log(aHas && !bHas && anon.status===401 ? "  ✓✓ TENANT ISOLATION WORKS — B cannot see A's rule, anon is blocked" : "  ✗ ISOLATION FAILED");

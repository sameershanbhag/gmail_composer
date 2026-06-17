const P = process.env.BASE || "http://localhost:3210";
console.log("=== pages (post-polish) ===");
for (const path of ["/", "/review", "/rules", "/settings"]) {
  try { const r = await fetch(P + path, { redirect: "manual" }); console.log(`  ${path.padEnd(10)} -> ${r.status}`); }
  catch (e) { console.log(`  ${path.padEnd(10)} -> ERROR ${e.message}`); }
}
console.log("\n=== Gmail OAuth start (no GCP creds → 400 expected) ===");
const o = await fetch(P + "/api/oauth/google/start", { redirect: "manual" });
console.log("  /api/oauth/google/start ->", o.status, o.status===400 ? "(correctly gated)" : o.status>=300&&o.status<400 ? "(redirecting to Google)" : "");
if (o.status === 400) { const j = await o.json(); console.log("  message:", j.error?.slice(0,80)); }

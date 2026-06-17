const P = process.env.BASE || "http://localhost:3210";

console.log("=== pages (new fonts force recompile) ===");
for (const path of ["/", "/rules", "/review", "/settings"]) {
  try {
    const r = await fetch(P + path, { redirect: "manual" });
    console.log(`  ${path.padEnd(10)} -> ${r.status}`);
  } catch (e) {
    console.log(`  ${path.padEnd(10)} -> ERROR ${e.message}`);
  }
}

console.log("\n=== POST /api/rules/analyze (AI-proposed rules) ===");
const a = await fetch(P + "/api/rules/analyze", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ minCount: 3 }),
}).then((r) => r.json());
console.log(`proposals: ${a.proposals?.length ?? 0}`);
for (const r of (a.proposals ?? []).slice(0, 8)) {
  const o = r.actionsJson?.[0];
  console.log(`  ${r.name}  ->  ${o ? o.category + "/" + o.action : "?"}  (${r.description})`);
}

console.log("\n=== GET /api/rules (active vs proposed) ===");
const all = await fetch(P + "/api/rules").then((r) => r.json());
const active = all.rules.filter((r) => r.status !== "proposed").length;
const proposed = all.rules.filter((r) => r.status === "proposed").length;
console.log(`active: ${active} | proposed: ${proposed}`);

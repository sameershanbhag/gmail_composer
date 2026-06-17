const P = process.env.BASE || "http://localhost:3210";

const s = await fetch(P + "/settings", { redirect: "manual" });
console.log("/settings page ->", s.status);

const cfg = await fetch(P + "/api/settings/model").then((r) => r.json());
console.log("\ncurrent model config:", JSON.stringify(cfg.config));
console.log("presets:", Object.keys(cfg.presets).join(", "));

console.log("\n=== test connection (local) ===");
const t1 = await fetch(P + "/api/settings/model/test", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ kind: "local" }),
}).then((r) => r.json());
console.log("local ->", JSON.stringify(t1));

console.log("\n=== test connection (openai, no key) ===");
const t2 = await fetch(P + "/api/settings/model/test", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ kind: "openai" }),
}).then((r) => r.json());
console.log("openai(no key) ->", JSON.stringify(t2));

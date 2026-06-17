const P = process.env.BASE || "http://localhost:3210";

for (const path of ["/", "/review", "/rules", "/settings"]) {
  try {
    const r = await fetch(P + path, { redirect: "manual" });
    console.log(`  ${path.padEnd(10)} -> ${r.status}`);
  } catch (e) {
    console.log(`  ${path.padEnd(10)} -> ERROR ${e.message}`);
  }
}

const rules = await (await fetch(P + "/api/rules")).json();
console.log(`\nrules: ${rules.rules.length} | categories: ${rules.categories.length}`);
for (const r of rules.rules.slice(0, 12)) {
  const o = r.actionsJson?.[0];
  console.log(
    `  [${r.enabled ? "on " : "off"}] p${String(r.priority).padEnd(4)} ${r.name}  -> ${o ? o.category + "/" + o.action : "?"}${o?.important ? " ★" : ""}`,
  );
}

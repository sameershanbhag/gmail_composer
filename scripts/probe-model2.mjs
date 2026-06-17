const BASE = process.env.LOCAL_AI_BASE_URL, MODEL = process.env.LOCAL_AI_MODEL;
// reason-first schema => chain-of-thought before committing to a label
const schema = { type:"object", properties:{
  think:{type:"string"},
  category:{type:"string",enum:["Marketing","Newsletter","Notifications","Social","Transactional","Updates","Personal","Work","Spam","Other"]},
  confidence:{type:"number"}, important:{type:"boolean"}
}, required:["think","category","confidence","important"], additionalProperties:false };
const rf = { type:"json_schema", json_schema:{ name:"c", strict:true, schema } };
const SYS = `You are an email classifier. Assign the email to exactly ONE category:
- Marketing: promotional/sales, usually List-Unsubscribe + Gmail PROMOTIONS.
- Newsletter: subscribed editorial/digests, mailing lists (List-Id).
- Notifications: automated app/service alerts (GitHub, Jira, CI, app updates).
- Social: social-network notifications.
- Transactional: receipts, orders, shipping, invoices, statements, bookings.
- Updates: account/policy/security status changes.
- Personal: human-written, non-work.
- Work: human/job-related needing attention.
- Spam: unsolicited junk/phishing (NOT opted-in marketing).
- Other: doesn't fit cleanly.
First write one short 'think' sentence, then 'category', 'confidence' (0-1), and 'important' (true only if it needs the user's personal attention).`;
const emails = [
  "From: deals@bigstore.com\nSubject: 50% OFF everything ends tonight!\nGmail category: PROMOTIONS\nList-Unsubscribe: present",
  "From: notifications@github.com\nSubject: [acme/api] PR #482: Fix race condition (review requested)\nList-Id: acme/api <api.acme.github.com>",
  "From: sarah.lee@gmail.com\nSubject: Re: dinner saturday?\nSnippet: works for me! 7pm at the usual place?",
  "From: receipts@uber.com\nSubject: Your Tuesday morning trip with Uber\nSnippet: Total $18.40. Thanks for riding.",
  "From: security@paypal.com\nSubject: New sign-in to your account\nSnippet: We noticed a new login from a new device.",
];
function extract(s){ if(!s) return null; const i=s.indexOf("{"); const j=s.lastIndexOf("}"); if(i<0||j<0) return null; try{return JSON.parse(s.slice(i,j+1));}catch{return null;} }
let total=0;
for(const e of emails){
  const t=Date.now();
  const r=await fetch(BASE+"/chat/completions",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({model:MODEL,messages:[{role:"system",content:SYS},{role:"user",content:e}],response_format:rf,temperature:0,max_tokens:250})});
  const j=await r.json(); const m=j.choices?.[0]?.message; const raw=(m?.content&&m.content.trim())?m.content:m?.reasoning_content;
  const o=extract(raw); const ms=Date.now()-t; total+=ms;
  console.log(`\n${e.split("\\n")[1]}  (${ms}ms, ${j.usage?.completion_tokens} toks)`);
  console.log(o ? `  => ${o.category}  conf=${o.confidence} important=${o.important}\n     think: ${(o.think||"").slice(0,120)}` : `  => PARSE FAIL: ${(raw||"").slice(0,150)}`);
}
console.log(`\nTOTAL ${total}ms for ${emails.length} emails = ${Math.round(total/emails.length)}ms/email`);

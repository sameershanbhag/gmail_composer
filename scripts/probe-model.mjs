const BASE = process.env.LOCAL_AI_BASE_URL;
const MODEL = process.env.LOCAL_AI_MODEL;
const ALT = "qwen/qwen3.6-35b-a3b";
const schema = { type:"object", properties:{
  category:{type:"string",enum:["Marketing","Newsletter","Notifications","Social","Transactional","Updates","Personal","Work","Spam","Other"]},
  confidence:{type:"number"}, important:{type:"boolean"}, reason:{type:"string"}
}, required:["category","confidence","important","reason"], additionalProperties:false };
const rf = { type:"json_schema", json_schema:{ name:"c", strict:true, schema } };
const msgs = [
  {role:"system",content:"Classify the email into one category. Output only the JSON object."},
  {role:"user",content:"From: deals@bigstore.com\nSubject: 50% OFF everything ends tonight!\nGmail category: PROMOTIONS\nList-Unsubscribe: present"}
];
async function call(label, body){
  const t=Date.now();
  try{
    const r=await fetch(BASE+"/chat/completions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    const j=await r.json(); const c=j.choices?.[0];
    console.log(`\n[${label}] ${Date.now()-t}ms finish=${c?.finish_reason} compl=${j.usage?.completion_tokens} reasoning_toks=${j.usage?.completion_tokens_details?.reasoning_tokens}`);
    console.log("  content :", JSON.stringify(c?.message?.content||"").slice(0,260));
    console.log("  reason  :", JSON.stringify(c?.message?.reasoning_content||"").slice(0,260));
  }catch(e){ console.log(`[${label}] ERROR ${e.message}`); }
}
await call("A mtp+schema+enable_thinking:false",{model:MODEL,messages:msgs,response_format:rf,temperature:0,max_tokens:500,chat_template_kwargs:{enable_thinking:false}});
await call("B mtp+plain(no schema)",{model:MODEL,messages:msgs,temperature:0,max_tokens:500});
await call("C alt(non-mtp)+schema",{model:ALT,messages:msgs,response_format:rf,temperature:0,max_tokens:500});

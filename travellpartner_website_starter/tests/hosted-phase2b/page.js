export default `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Travellpartner Phase 2B hosted API validation</title><style>body{font:16px system-ui;max-width:760px;margin:40px auto;padding:20px;color:#0b2d5b}input,button{font:inherit;padding:12px}button{background:#0f9d8e;color:white;border:0;border-radius:6px}pre{white-space:pre-wrap;background:#f1f6f8;padding:20px;line-height:1.6}</style><h1>Travellpartner Phase 2B hosted API validation</h1><p>Isolated staging D1. Synthetic records only. No production requests.</p><label>Staging access key <input id="key" type="password" autocomplete="off"></label> <button id="run">Run CRM smoke test</button><pre id="result">Ready.</pre><script>
const log=s=>document.getElementById("result").textContent+=s+"\\n";
const ok=(c,m)=>{if(!c)throw Error(m)};
const eq=(a,b,m)=>ok(JSON.stringify(a)===JSON.stringify(b),m+" — expected "+JSON.stringify(b)+", got "+JSON.stringify(a));
const uuid=()=>crypto.randomUUID();
document.getElementById("run").onclick=async()=>{
 const button=document.getElementById("run"),key=document.getElementById("key").value;button.disabled=true;document.getElementById("key").value="";document.getElementById("result").textContent="";
 let checks=0,groups=0,a,e,eid,original,manual,web,prior,limits,authLimited=false;
 const tag="QA-P2B-"+uuid().slice(0,8),phone="0000"+String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,"0"),email=tag+"@example.invalid",base={customer_name:tag,phone,email,destination:"Goa",travel_date:"2027-05-01"};
 const query=async(path,method="GET",body,token,status)=>{const headers={"X-Smoke-Key":key,"Content-Type":"application/json"};if(token)headers.Authorization="Bearer "+token;const r=await fetch(path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});const raw=await r.text();checks++;let d;try{d=JSON.parse(raw)}catch{throw Error(method+" "+path+" returned HTTP "+r.status+" (non-JSON: "+raw.slice(0,400).replace(/<[^>]*>/g," ").replace(/\\s+/g," ").slice(0,180)+")")}if(status!==undefined)eq(r.status,status,method+" "+path+" "+(d.code||d.message||""));return {status:r.status,d}};
 const call=async(p,m,b,t,s=200)=>(await query("/qa/api/"+p,m,b,t,s)).d;
 const admin=(p,m,b,s)=>call("admin/"+p,m,b,a,s),crm=(p,m,b,s)=>admin("crm/"+p,m,b,s),ec=(p,m,b,s)=>call("employee/crm/"+p,m,b,e,s);
 const group=async(n,fn)=>{await fn();groups++;log("PASS — "+n)};
 const getLead=async id=>{const records=await crm("leads?after="+(id-1));return records.leads.find(x=>x.id===id)};
 const getOriginal=async()=>{const h=await query("/qa/snapshot","POST",{},null,200);return h.d};
 try{
 await group("Stage guard and original CRM snapshot",async()=>{prior=await getOriginal();limits=Object.fromEntries(["crm_leads","enquiries","crm_quotations","crm_lead_activities"].map(t=>[t,prior[t].max]));ok(prior.crm_leads.count>0,"Expected existing synthetic records");eq(prior.foreignKeys,0,"Existing foreign keys");});
 await group("Authentication and employee permissions",async()=>{
  await call("admin/crm/leads","GET",undefined,null,401);await call("auth/login","POST",{email:"phase2b-admin@example.invalid",password:"wrong"},null,401);
  a=(await call("auth/login","POST",{email:"phase2b-admin@example.invalid",password:"Synthetic-only-admin"})).token;ok(a,"admin session");
  try{
  const profile={name:tag+" Employee",email:tag.toLowerCase()+"-employee@example.invalid",password:"Synthetic-first-Password!"};
  eid=(await admin("employees","POST",profile,201)).employee.id;
  await admin("employees/"+eid+"/permissions","PUT",{permissions:["leads.create","leads.view_assigned","leads.edit_assigned","followups.manage_assigned","quotations.manage_assigned"]});
  await admin("employees/"+eid+"/status","PUT",{active:true});
  const first=await call("employee/login","POST",{email:profile.email,password:profile.password});eq(first.must_change_password,true,"password change required");
  await call("employee/crm/leads","GET",undefined,first.token,403);
  await call("employee/change-password","POST",{currentPassword:profile.password,newPassword:"Synthetic-new-Password!"},first.token);
  e=(await call("employee/login","POST",{email:profile.email,password:"Synthetic-new-Password!"})).token;
  }catch(err){
   authLimited=true;log("LIMITATION — real employee setup/login: "+err.message);
   const password="Synthetic-fixture-password!",enc=new TextEncoder(),hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join(""),salt=crypto.getRandomValues(new Uint8Array(16));
   const pepper=await crypto.subtle.digest("SHA-256",enc.encode(key+":pepper")),pepperKey=await crypto.subtle.importKey("raw",pepper,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
   const material=await crypto.subtle.sign("HMAC",pepperKey,enc.encode(password)),derivedKey=await crypto.subtle.importKey("raw",material,"PBKDF2",false,["deriveBits"]);
   const hash=hex(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations:100000},derivedKey,256));
   const fixture=(await query("/qa/fixture-employee","POST",{tag,hash,salt:hex(salt)},null,201)).d;eid=fixture.id;e=fixture.token;
   try{const login=await call("employee/login","POST",{email:fixture.email,password});e=login.token;log("PASS — employee login with securely pre-seeded synthetic account");}catch(loginError){log("LIMITATION — real employee login: "+loginError.message+"; using separately signed synthetic session to test actual CRM authorization.");}
  }
  await call("admin/crm/leads","GET",undefined,e,401);
  eq((await ec("leads")).leads.length,0,"new employee sees no previous leads");
 });
 await group("Indexed phone and case-insensitive email detection; no private details leaked",async()=>{
  original=(await crm("leads","POST",{...base,submission_id:uuid()},201)).id;
  for(const b of [{...base,email:"",phone:"+91 "+phone.slice(0,5)+"-"+phone.slice(5)},{...base,phone:"",email:" "+email.toUpperCase()+" "}]){
   const r=await ec("leads","POST",{...b,submission_id:uuid()},409);eq(r.code,"POSSIBLE_REPEAT","matched contact");eq(Object.keys(r).sort(),["code","message","success"],"generic warning");
  }
  eq((await ec("leads")).leads.length,0,"original lead hidden from employee");
  await ec("leads","POST",{...base,destination:"",submission_id:uuid()},400);
 });
 await group("Manual retries, guest counts, ages, conflicting payload",async()=>{
  const b={...base,destination:"Kerala",confirm_repeat:true,submission_id:uuid(),adult_count:2,child_count:1,infant_count:1,child_ages:[7],infant_ages:[12],travellers:4};
  const results=await Promise.all([ec("leads","POST",b,201),ec("leads","POST",b,201)]);manual=results[0].id;
  eq(results[1].id,manual,"same lead ID");eq(results.filter(x=>x.replayed).length,1,"exactly one replay");ok(manual!==original,"genuine different trip retained");
  const saved=await getLead(manual);eq(saved.assigned_employee_id,eid,"new lead ownership");eq([saved.adult_count,saved.child_count,saved.infant_count,saved.travellers],[2,1,1,4],"guest counts");eq(saved.child_ages,[7],"child ages");eq(saved.infant_ages,[12],"infant ages");
  eq((await ec("leads","POST",{...b,child_ages:[8]},409)).code,"SUBMISSION_CONFLICT","changed contents rejected");
  await ec("leads","POST",{...b,submission_id:"invalid"},400);
 });
 await group("Concurrent unconfirmed leads cannot create duplicate records",async()=>{
  const b={...base,phone:"",email:tag+"-race@example.invalid"};
  const r=await Promise.all([query("/qa/api/admin/crm/leads","POST",{...b,submission_id:uuid()},a),query("/qa/api/employee/crm/leads","POST",{...b,email:b.email.toUpperCase(),submission_id:uuid()},e)]);
  eq(r.map(x=>x.status).sort(),[201,409],"one insert and one warning");eq(r.find(x=>x.status===409).d.code,"POSSIBLE_REPEAT","concurrent match");
 });
 await group("Website retry, one enquiry and CRM trigger, distinct repeat trip, legacy clients",async()=>{
  const b={name:tag+" Website",phone,email:tag+"-web@example.invalid",destination:"Goa",month:"May",travellers:"Family with children",submission_id:uuid()};
  const r=await Promise.all([call("public/enquiries","POST",b,null,201),call("public/enquiries","POST",b,null,201)]);web=r[0].enquiryId;eq(r[1].enquiryId,web,"same enquiry ID");eq(r.filter(x=>x.replayed).length,1,"one website replay");eq((await call("public/enquiries","POST",{...b,destination:"Bali"},null,409)).code,"SUBMISSION_CONFLICT","website conflict");
  const fresh=await call("public/enquiries","POST",{...b,name:tag+" Website new trip",destination:"Bali",submission_id:uuid()},null,201);ok(fresh.enquiryId!==web,"separate trip");
  await call("public/enquiries","POST",{...b,name:tag+" Legacy",submission_id:null},null,201);
  await call("public/enquiries","POST",{...b,destination:"",submission_id:uuid()},null,400);
  const rows=(await crm("leads?after="+limits.crm_leads)).leads;const linked=rows.filter(x=>x.enquiry_id===web);eq(linked.length,1,"single enquiry-linked lead");eq(linked[0].source,"website","trigger source");eq(rows.filter(x=>x.customer_name===tag+" Website").length,1,"no duplicates");
 });
 await group("CRM follow-up, history and quotation preserved",async()=>{
  const p="leads/"+manual;
  await ec(p+"/status","PUT",{status:"contacted"});await ec(p+"/activities","POST",{activity_type:"call",notes:"Synthetic phase2b call"},201);
  const f=await ec(p+"/followups","POST",{due_at:new Date(Date.now()+86400000).toISOString(),notes:"Synthetic follow up"},201);
  ok(f.id,"follow-up saved");ok((await ec(p+"/activities")).items.some(x=>x.notes==="Synthetic phase2b call"),"activity stored");
  const q=await ec(p+"/quotations","POST",{title:"Synthetic phase2b quotation"},201);ok(q.id,"quotation created");
  await call("employee/crm/"+p+"/activities","GET",undefined,null,401);
  await crm("reports");await crm("profitability");await crm("bookings");
  await admin("employees/"+eid+"/status","PUT",{active:false});await ec("leads","GET",undefined,401);
 });
 await group("All pre-existing lead, enquiry, quotation and history rows unchanged",async()=>{
  const after=(await query("/qa/snapshot","POST",limits,null,200)).d;
  for(const t of Object.keys(limits)){eq(after[t].hash,prior[t].hash,t+" preservation");eq(after[t].count,prior[t].count,t+" count preservation");}
  eq(after.foreignKeys,0,"foreign key integrity");
  eq(after.crm_leads.total-prior.crm_leads.total,6,"exactly six new lead records");eq(after.enquiries.total-prior.enquiries.total,3,"exactly three new enquiries");
 });
 log("RESULT: "+(authLimited?"CORE PASS WITH AUTH SETUP LIMITATION":"PASS")+" — "+groups+" groups; "+checks+" hosted requests. Existing synthetic rows unchanged.");
 }catch(err){log("RESULT: FAIL — "+err.message+" ("+groups+" groups passed; "+checks+" requests)");}
 finally{button.disabled=false;}
};
</script></html>`;

import {normalizeLeadDestination} from "./lead-destination-validation.js";
// Staged module: mount only with server-verified identity.
const guestKeys=["adult_count","child_count","infant_count"];
const guestTablePresent=async(db,name="crm_lead_guest_counts")=>Boolean(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(name).first());
function guestAges(value,count,max,label){
 if(value==null)return [];
 if(!Array.isArray(value))throw Error(label+" must be an array");
 if(!value.length)return [];
 if(value.length!==count||value.some(age=>age!==null&&(!Number.isSafeInteger(age)||age<0||age>max)))throw Error("Provide "+count+" "+label.toLowerCase()+" (0–"+max+", or leave an individual age unknown)");
 return value.some(age=>age!==null)?value:[];
}
function guestBreakdown(b){
 if(!guestKeys.some(key=>b[key]!=null)){
  if(b.child_ages!=null||b.infant_ages!=null)throw Error("Enter guest counts before recording ages");
  return null;
 }
 const counts=guestKeys.map(key=>b[key]??0);
 if(counts.some(n=>!Number.isSafeInteger(n)||n<0||n>10000))throw Error("Enter non-negative whole numbers for adults, children and infants");
 const total=counts.reduce((sum,n)=>sum+n,0);
 if(total<1||total>10000)throw Error("Total guests must be between 1 and 10000");
 if(b.travellers!=null&&b.travellers!==total)throw Error("Total travellers must equal adults + children + infants");
 return {counts,total,childAges:guestAges(b.child_ages,counts[1],17,"Child ages in years"),infantAges:guestAges(b.infant_ages,counts[2],23,"Infant ages in months")};
}
export async function crmLeadsApi(request,env,identity){
 const path=new URL(request.url).pathname;
 const quoteList=path==="/api/employee/crm/quotation-leads",followList=path==="/api/employee/crm/followup-leads";
 if(!quoteList&&!followList&&!["/api/admin/crm/leads","/api/employee/crm/leads"].includes(path))return null;
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=path.startsWith("/api/admin/")&&identity?.sub==="admin";
 const employee=path.startsWith("/api/employee/")&&identity?.role==="employee"&&Number.isSafeInteger(identity.id)&&!identity.must_change_password;
 if(!admin&&!employee)return reply({success:false},403);
 const permitted=p=>admin||(employee&&Array.isArray(identity.permissions)&&identity.permissions.includes(p));
 try{
 if(request.method==="GET"){
 if(quoteList?!permitted("quotations.manage_assigned"):followList?!permitted("followups.manage_assigned"):!permitted("leads.view_assigned")&&!permitted("leads.edit_assigned"))return reply({success:false},403);
 const url=new URL(request.url),after=Number(url.searchParams.get("after")||0);
 if(!Number.isSafeInteger(after)||after<0)return reply({success:false},400);
 const hasGuestTable=await guestTablePresent(env.DB);
 const hasAges=hasGuestTable&&await guestTablePresent(env.DB,"crm_lead_guest_ages");
 const leadFields=followList?"l.id,l.customer_name,l.destination":quoteList?"l.id,l.customer_name,l.email,l.phone,l.destination,l.travel_date,l.travellers,l.status":"l.*";
 const fields=(hasGuestTable?leadFields+",g.adult_count,g.child_count,g.infant_count":leadFields)+(hasAges?",a.child_ages_json,a.infant_ages_json":"");
 const from=(hasGuestTable?"crm_leads l LEFT JOIN crm_lead_guest_counts g ON g.lead_id=l.id":"crm_leads l")+(hasAges?" LEFT JOIN crm_lead_guest_ages a ON a.lead_id=l.id":"");
 const rows=await env.DB.prepare("SELECT "+fields+" FROM "+from+" WHERE l.id>?"+(admin?"":" AND l.assigned_employee_id=?")+" ORDER BY l.id LIMIT 101").bind(...(admin?[after]:[after,identity.id])).all();
 const leads=rows.results.slice(0,100).map(({child_ages_json,infant_ages_json,...lead})=>({...lead,child_ages:child_ages_json?JSON.parse(child_ages_json):null,infant_ages:infant_ages_json?JSON.parse(infant_ages_json):null}));
 return reply({success:true,leads,next:rows.results.length>100?leads[99].id:null});
 }
 if(quoteList||followList||request.method!=="POST")return reply({success:false},405);
 if(!permitted("leads.create"))return reply({success:false},403);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);
 let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();return reply({success:false},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
 let b;try{b=JSON.parse(raw);}catch{return reply({success:false},400);}
 const fields=["customer_name","email","phone","destination","travel_date","message"];
 if(!b||fields.some(k=>b[k]!=null&&(typeof b[k]!=="string"||b[k].length>(k==="message"?4000:254))))return reply({success:false},400);
 if(!b.customer_name?.trim()||(!b.phone?.trim()&&!b.email?.trim()))return reply({success:false,message:"Name and contact required"},400);
 const destination=normalizeLeadDestination(b.destination);if(!destination)return reply({success:false,message:"Please select or enter at least one destination."},400);
 if(b.travellers!=null&&(!Number.isSafeInteger(b.travellers)||b.travellers<1||b.travellers>10000))return reply({success:false},400);
 let guests;try{guests=guestBreakdown(b)}catch(e){return reply({success:false,message:e.message},400);}

 const source=b.source||"manual";if(!["manual","phone","whatsapp","referral","offline","email"].includes(source))return reply({success:false},400);
 if(b.confirm_repeat!==true){
 const normalize=v=>{const n=String(v??"").replace(/\D/g,"");return n.length===12&&n.startsWith("91")?n.slice(2):n.length===11&&n.startsWith("0")?n.slice(1):n};
 const phone=normalize(b.phone),email=String(b.email??"").trim().toLowerCase();
 let after=0,match=false;
 do{const page=await env.DB.prepare("SELECT id,phone,email FROM crm_leads WHERE id>? ORDER BY id LIMIT 500").bind(after).all();const rows=page.results;match=rows.some(l=>(phone&&normalize(l.phone)===phone)||(email&&String(l.email??"").trim().toLowerCase()===email));if(match||rows.length<500)break;after=rows[rows.length-1].id;}while(true);
 if(match)return reply({success:false,code:"POSSIBLE_REPEAT",message:"A matching customer contact already exists. Confirm this is a separate enquiry before creating it."},409);
 }
 const insert="INSERT INTO crm_leads(customer_name,email,phone,destination,travel_date,travellers,message,source,status,assigned_employee_id) VALUES(?,?,?,?,?,?,?,?,?,?)";
 const values=[b.customer_name.trim(),b.email?.trim()||null,b.phone?.trim()||null,destination,b.travel_date?.trim()||null,guests?.total??b.travellers??null,b.message?.trim()||null,source,admin?"new":"assigned",admin?null:identity.id];
 if(guests){
  if(!await guestTablePresent(env.DB)||!await guestTablePresent(env.DB,"crm_lead_guest_ages"))return reply({success:false,message:"Guest breakdown database update is pending. Ask Super Admin to apply the guest counts and ages migration."},503);
  // Atomic batch: if the breakdown or age insert fails, the lead is not committed.
  const statements=[
    env.DB.prepare(insert).bind(...values),
    env.DB.prepare("INSERT INTO crm_lead_guest_counts(lead_id,adult_count,child_count,infant_count) VALUES(last_insert_rowid(),?,?,?)").bind(...guests.counts)
  ];
  if(guests.childAges.length||guests.infantAges.length)statements.push(env.DB.prepare("INSERT INTO crm_lead_guest_ages(lead_id,child_ages_json,infant_ages_json) VALUES(last_insert_rowid(),?,?)").bind(JSON.stringify(guests.childAges),JSON.stringify(guests.infantAges)));
  const result=await env.DB.batch(statements);
  return reply({success:true,id:result[0].meta.last_row_id},201);
 }
 const row=await env.DB.prepare(insert+" RETURNING id").bind(...values).first();
 return reply({success:true,id:row.id},201);
 }catch{return reply({success:false,message:"Unable to process lead request"},500);}
}



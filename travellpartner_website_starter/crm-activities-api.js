// Mount only behind verified server identity.
export async function crmActivitiesApi(request,env,identity){
 const url=new URL(request.url);
 const overview=url.pathname.match(/^\/api\/(admin|employee)\/crm\/followups$/);
 if(overview){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=overview[1]==="admin"&&identity?.sub==="admin";
 const employee=overview[1]==="employee"&&identity?.role==="employee"&&Number.isSafeInteger(identity.id)&&!identity.must_change_password&&identity.permissions?.includes("followups.manage_assigned");
 if(!admin&&!employee)return reply({success:false},403);
 if(request.method!=="GET")return reply({success:false},405);
 const after=Number(url.searchParams.get("after")||0);
 if(!Number.isSafeInteger(after)||after<0)return reply({success:false},400);
 try{const r=await env.DB.prepare("SELECT f.id,f.lead_id,f.due_at,f.notes,f.status,f.completed_at,l.customer_name,l.destination,l.assigned_employee_id,e.name AS employee_name FROM crm_followups f JOIN crm_leads l ON l.id=f.lead_id LEFT JOIN employee_accounts e ON e.id=l.assigned_employee_id WHERE f.id>? AND (?=1 OR l.assigned_employee_id=?) ORDER BY f.id LIMIT 101").bind(after,admin?1:0,admin?null:identity.id).all();const items=r.results.slice(0,100);return reply({success:true,items,next:r.results.length>100?items[99].id:null});}catch{return reply({success:false,message:"Unable to load follow-ups"},500);}
 }
 const m=new URL(request.url).pathname.match(/^\/api\/(admin|employee)\/crm\/leads\/(\d+)\/(activities|followups)(?:\/(\d+))?$/);
 if(!m)return null;
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=m[1]==="admin"&&identity?.sub==="admin";
 const employee=m[1]==="employee"&&identity?.role==="employee"&&Number.isSafeInteger(identity.id)&&!identity.must_change_password;
 if(!admin&&!employee)return reply({success:false},403);
 const activity=m[3]==="activities",method=request.method;
 const permission=activity?(method==="GET"?"leads.view_assigned":"leads.edit_assigned"):"followups.manage_assigned";
 if(!admin&&!identity.permissions?.includes(permission)&&!(activity&&method==="GET"&&identity.permissions?.includes("leads.edit_assigned")))return reply({success:false},403);
 const id=Number(m[2]),item=m[4]?Number(m[4]):null;
 if(!Number.isSafeInteger(id)||id<1||(item!==null&&(!Number.isSafeInteger(item)||item<1)))return reply({success:false},400);
 const db=env.DB,actor=admin?"admin":"employee:"+identity.id;
 const guard="id=? AND (?=1 OR assigned_employee_id=?)",args=[id,admin?1:0,admin?null:identity.id];
 try{
 if(!await db.prepare("SELECT id FROM crm_leads WHERE "+guard).bind(...args).first())return reply({success:false},404);
 if(method==="GET"&&item===null){
 const table=activity?"crm_lead_activities":"crm_followups";
 const after=Number(new URL(request.url).searchParams.get("after")||0);
 if(!Number.isSafeInteger(after)||after<0)return reply({success:false},400);
 const r=await db.prepare("SELECT * FROM "+table+" WHERE lead_id=? AND id>? AND EXISTS(SELECT 1 FROM crm_leads WHERE "+guard+") ORDER BY id LIMIT 101").bind(id,after,...args).all();
 const rows=r.results.slice(0,100);return reply({success:true,items:rows,next:r.results.length>100?rows[99].id:null});
 }
 if(!(method==="POST"&&item===null)&&!(method==="PUT"&&!activity&&item!==null))return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);
 let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();return reply({success:false},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
 let b;try{b=JSON.parse(raw);}catch{return reply({success:false},400);}
 if(!b||typeof b!=="object"||(b.notes!=null&&(typeof b.notes!=="string"||b.notes.length>4000)))return reply({success:false},400);
 if(activity){
 if(!["call","whatsapp","email","meeting","note"].includes(b.activity_type)||!b.notes?.trim())return reply({success:false},400);
 const row=await db.prepare("INSERT INTO crm_lead_activities(lead_id,actor,activity_type,notes) SELECT id,?,?,? FROM crm_leads WHERE "+guard+" RETURNING id").bind(actor,b.activity_type,b.notes.trim(),...args).first();
 return row?reply({success:true,id:row.id},201):reply({success:false},404);
 }
 if(method==="POST"){
 if(typeof b.due_at!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/.test(b.due_at)||!Number.isFinite(Date.parse(b.due_at)))return reply({success:false,message:"Provide date and time with timezone"},400);
 const due=new Date(b.due_at).toISOString();
 const row=await db.prepare("INSERT INTO crm_followups(lead_id,employee_id,due_at,notes) SELECT id,assigned_employee_id,?,? FROM crm_leads WHERE "+guard+" RETURNING id").bind(due,b.notes?.trim()||null,...args).first();
 return row?reply({success:true,id:row.id},201):reply({success:false},404);
 }
 if(b.action==="reschedule"){
 if(typeof b.due_at!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(b.due_at)||!Number.isFinite(Date.parse(b.due_at))||Date.parse(b.due_at)<=Date.now()||typeof b.reason!=="string"||!b.reason.trim()||b.reason.length>1000)return reply({success:false,message:"Provide a future date and a rescheduling reason"},400);
 const due=new Date(b.due_at).toISOString();
 const old=await db.prepare("SELECT due_at FROM crm_followups WHERE id=? AND lead_id=? AND status='pending' AND EXISTS(SELECT 1 FROM crm_leads WHERE "+guard+")").bind(item,id,...args).first();
 if(!old)return reply({success:false,message:"Pending follow-up not found"},409);
 const condition="id=? AND lead_id=? AND status='pending' AND due_at=? AND EXISTS(SELECT 1 FROM crm_leads WHERE "+guard+")";
 const params=[item,id,old.due_at,...args];
 const results=await db.batch([db.prepare("INSERT INTO crm_lead_activities(lead_id,actor,activity_type,notes) SELECT lead_id,?,'note',? FROM crm_followups WHERE "+condition).bind(actor,"Follow-up #"+item+" rescheduled from "+old.due_at+" to "+due+". Reason: "+b.reason.trim(),...params),db.prepare("UPDATE crm_followups SET due_at=? WHERE "+condition).bind(due,...params)]);
 return results[1].meta.changes===1?reply({success:true}):reply({success:false,message:"Follow-up changed; refresh and retry"},409);
 }
 if(!["completed","cancelled"].includes(b.status))return reply({success:false},400);
 const r=await db.prepare("UPDATE crm_followups SET status=?,completed_at=CASE WHEN ?='completed' THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=? AND lead_id=? AND status='pending' AND EXISTS(SELECT 1 FROM crm_leads WHERE "+guard+")").bind(b.status,b.status,item,id,...args).run();
 return r.meta.changes===1?reply({success:true}):reply({success:false,message:"Follow-up unavailable or already closed"},409);
 }catch{return reply({success:false,message:"Unable to process activity request"},500);}
}


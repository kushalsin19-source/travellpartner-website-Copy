// Staged module: mount only with server-verified identity.
export async function crmLeadsApi(request,env,identity){
 const path=new URL(request.url).pathname;
 if(!["/api/admin/crm/leads","/api/employee/crm/leads"].includes(path))return null;
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=path.startsWith("/api/admin/")&&identity?.sub==="admin";
 const employee=path.startsWith("/api/employee/")&&identity?.role==="employee"&&Number.isSafeInteger(identity.id)&&!identity.must_change_password;
 if(!admin&&!employee)return reply({success:false},403);
 const permitted=p=>admin||(employee&&Array.isArray(identity.permissions)&&identity.permissions.includes(p));
 try{
 if(request.method==="GET"){
 if(!permitted("leads.view_assigned"))return reply({success:false},403);
 const url=new URL(request.url),after=Number(url.searchParams.get("after")||0);
 if(!Number.isSafeInteger(after)||after<0)return reply({success:false},400);
 const rows=admin?await env.DB.prepare("SELECT * FROM crm_leads WHERE id>? ORDER BY id LIMIT 101").bind(after).all():await env.DB.prepare("SELECT * FROM crm_leads WHERE id>? AND assigned_employee_id=? ORDER BY id LIMIT 101").bind(after,identity.id).all();
 const leads=rows.results.slice(0,100);
 return reply({success:true,leads,next:rows.results.length>100?leads[99].id:null});
 }
 if(request.method!=="POST")return reply({success:false},405);
 if(!permitted("leads.create"))return reply({success:false},403);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);
 let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();return reply({success:false},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
 let b;try{b=JSON.parse(raw);}catch{return reply({success:false},400);}
 const fields=["customer_name","email","phone","destination","travel_date","message"];
 if(!b||fields.some(k=>b[k]!=null&&(typeof b[k]!=="string"||b[k].length>(k==="message"?4000:254))))return reply({success:false},400);
 if(!b.customer_name?.trim()||(!b.phone?.trim()&&!b.email?.trim()))return reply({success:false,message:"Name and contact required"},400);
 if(b.travellers!=null&&(!Number.isSafeInteger(b.travellers)||b.travellers<1||b.travellers>10000))return reply({success:false},400);
 const source=b.source||"manual";if(!["manual","phone","whatsapp","referral","offline","email"].includes(source))return reply({success:false},400);
 if(b.confirm_repeat!==true){
 const normalize=v=>{const n=String(v??"").replace(/\D/g,"");return n.length===12&&n.startsWith("91")?n.slice(2):n.length===11&&n.startsWith("0")?n.slice(1):n};
 const phone=normalize(b.phone),email=String(b.email??"").trim().toLowerCase();
 let after=0,match=false;
 do{const page=await env.DB.prepare("SELECT id,phone,email FROM crm_leads WHERE id>? ORDER BY id LIMIT 500").bind(after).all();const rows=page.results;match=rows.some(l=>(phone&&normalize(l.phone)===phone)||(email&&String(l.email??"").trim().toLowerCase()===email));if(match||rows.length<500)break;after=rows[rows.length-1].id;}while(true);
 if(match)return reply({success:false,code:"POSSIBLE_REPEAT",message:"A matching customer contact already exists. Confirm this is a separate enquiry before creating it."},409);
 }
 const row=await env.DB.prepare("INSERT INTO crm_leads(customer_name,email,phone,destination,travel_date,travellers,message,source,status,assigned_employee_id) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING id").bind(b.customer_name.trim(),b.email?.trim()||null,b.phone?.trim()||null,b.destination?.trim()||null,b.travel_date?.trim()||null,b.travellers??null,b.message?.trim()||null,source,admin?"new":"assigned",admin?null:identity.id).first();
 return reply({success:true,id:row.id},201);
 }catch{return reply({success:false,message:"Unable to process lead request"},500);}
}

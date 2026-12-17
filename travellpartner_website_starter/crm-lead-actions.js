// Requires verified server identity; not a public route.
export async function crmLeadActions(request,env,identity){
 const m=new URL(request.url).pathname.match(/^\/api\/(admin|employee)\/crm\/leads\/(\d+)\/(assignment|status)$/);
 if(!m)return null;
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=m[1]==="admin"&&identity?.sub==="admin";
 const employee=m[1]==="employee"&&identity?.role==="employee"&&Number.isSafeInteger(identity.id)&&!identity.must_change_password;
 if(!admin&&!employee)return reply({success:false},403);
 if(request.method!=="PUT")return reply({success:false},405);
 if(m[3]==="assignment"&&!admin)return reply({success:false},403);
 if(!admin&&!identity.permissions?.includes("leads.edit_assigned"))return reply({success:false},403);
 const id=Number(m[2]);if(!Number.isSafeInteger(id)||id<1)return reply({success:false},400);
 try{
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);
 let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return reply({success:false},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
 let b;try{b=JSON.parse(raw);}catch{return reply({success:false},400);}
 if(!b||typeof b!=="object")return reply({success:false},400);
 const db=env.DB,actor=admin?"admin":"employee:"+identity.id;
 const lead=await db.prepare("SELECT id,status,assigned_employee_id FROM crm_leads WHERE id=?").bind(id).first();
 if(!lead||(!admin&&lead.assigned_employee_id!==identity.id))return reply({success:false},404);
 if(m[3]==="assignment"){
 const owner=b.employee_id;
 if(owner!==null&&(!Number.isSafeInteger(owner)||owner<1))return reply({success:false},400);
 if(owner===lead.assigned_employee_id)return reply({success:true,unchanged:true});
 const guard="id=? AND assigned_employee_id IS ? AND status=? AND (? IS NULL OR EXISTS(SELECT 1 FROM employee_accounts WHERE id=? AND active=1))";
 const args=[id,lead.assigned_employee_id,lead.status,owner,owner];
 const next=owner!==null&&lead.status==="new"?"assigned":lead.status;
 const statements=[
 db.prepare("INSERT INTO crm_lead_assignments(lead_id,employee_id,actor) SELECT id,?,? FROM crm_leads WHERE "+guard).bind(owner,actor,...args),
 db.prepare("UPDATE crm_followups SET employee_id=? WHERE lead_id=? AND status='pending' AND EXISTS(SELECT 1 FROM crm_leads WHERE "+guard+")").bind(owner,id,...args)
 ];
 if(next!==lead.status)statements.push(db.prepare("INSERT INTO crm_lead_status_history(lead_id,old_status,new_status,actor) SELECT id,status,?,? FROM crm_leads WHERE "+guard).bind(next,actor,...args));
 statements.push(db.prepare("UPDATE crm_leads SET assigned_employee_id=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE "+guard).bind(owner,next,...args));
 const results=await db.batch(statements);
 return results[results.length-1].meta.changes===1?reply({success:true}):reply({success:false,message:"Lead changed or employee unavailable"},409);
 }
 const allowed=["new","assigned","contacted","requirement_collected","quotation_shared","revision_requested","negotiation","on_hold","lost","closed"];
 if(!allowed.includes(b.status)||(!admin&&["new","assigned","closed"].includes(b.status))||lead.status==="confirmed")return reply({success:false,message:"Status not allowed"},400);
 if(b.status==="assigned"&&lead.assigned_employee_id===null)return reply({success:false,message:"Assign an employee first"},400);
 if(b.status===lead.status)return reply({success:true,unchanged:true});
 const guard="id=? AND status=? AND assigned_employee_id IS ?";
 const args=[id,lead.status,lead.assigned_employee_id];
 const results=await db.batch([
 db.prepare("INSERT INTO crm_lead_status_history(lead_id,old_status,new_status,actor) SELECT id,status,?,? FROM crm_leads WHERE "+guard).bind(b.status,actor,...args),
 db.prepare("UPDATE crm_leads SET status=?,updated_at=CURRENT_TIMESTAMP WHERE "+guard).bind(b.status,...args)
 ]);
 return results[1].meta.changes===1?reply({success:true}):reply({success:false,message:"Lead changed; refresh and retry"},409);
 }catch{return reply({success:false,message:"Unable to update lead"},500);}
}

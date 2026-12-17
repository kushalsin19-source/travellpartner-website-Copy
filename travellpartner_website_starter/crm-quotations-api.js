export async function crmQuotationsApi(request,env,identity){
 const url=new URL(request.url),m=url.pathname.match(/^\/api\/(admin|employee)\/crm\/leads\/(\d+)\/quotations$/);
 if(!m)return null;
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=m[1]==="admin"&&identity?.sub==="admin";
 const employee=m[1]==="employee"&&identity?.role==="employee"&&Number.isSafeInteger(identity.id)&&!identity.must_change_password&&identity.permissions?.includes("quotations.manage_assigned");
 if(!admin&&!employee)return reply({success:false},403);
 const id=Number(m[2]);if(!Number.isSafeInteger(id)||id<1)return reply({success:false},400);
 const db=env.DB,actor=admin?"admin":"employee:"+identity.id;
 const guard="id=? AND (?=1 OR assigned_employee_id=?)",args=[id,admin?1:0,admin?null:identity.id];
 try{
 if(!await db.prepare("SELECT id FROM crm_leads WHERE "+guard).bind(...args).first())return reply({success:false},404);
 if(request.method==="GET"){
 const after=Number(url.searchParams.get("after")||0);if(!Number.isSafeInteger(after)||after<0)return reply({success:false},400);
 const r=await db.prepare("SELECT q.id,q.title,q.created_by,q.created_at FROM crm_quotations q WHERE q.lead_id=? AND q.id>? AND EXISTS(SELECT 1 FROM crm_leads WHERE "+guard+") ORDER BY q.id LIMIT 101").bind(id,after,...args).all();
 const items=r.results.slice(0,100);return reply({success:true,items,next:r.results.length>100?items[99].id:null});
 }
 if(request.method!=="POST")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();return reply({success:false},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
 let b;try{b=JSON.parse(raw)}catch{return reply({success:false},400)}
 if(typeof b?.title!=="string"||!b.title.trim()||b.title.length>254)return reply({success:false,message:"Quotation title required"},400);
 const row=await db.prepare("INSERT INTO crm_quotations(lead_id,title,created_by) SELECT id,?,? FROM crm_leads WHERE "+guard+" RETURNING id").bind(b.title.trim(),actor,...args).first();
 return row?reply({success:true,id:row.id},201):reply({success:false},404);
 }catch{return reply({success:false,message:"Unable to process quotation request"},500)}
}

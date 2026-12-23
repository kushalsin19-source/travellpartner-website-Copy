import actual from "../../worker.js";
import page from "./page.js";
const hex = async v => [...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v)))].map(n=>n.toString(16).padStart(2,"0")).join("");
const json=(d,status=200)=>Response.json(d,{status,headers:{"Cache-Control":"no-store"}});
const tables=["crm_leads","enquiries","crm_quotations","crm_lead_activities"];
export default {async fetch(request,env){
 const url=new URL(request.url);
 if(url.pathname==="/"&&request.method==="GET")return new Response(page,{headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'"}});
 try {
  // Fail closed before accessing CRM tables. Only the isolated synthetic D1 contains this gate.
  const key=request.headers.get("X-Smoke-Key")||"";
  if(key.length<32||key.length>128||!await env.DB.prepare("SELECT marker FROM qa_phase2b_access WHERE marker='phase2b-hosted-only' AND access_key=?").bind(key).first()||!await env.DB.prepare("SELECT 1 AS ok FROM qa_stage_guard LIMIT 1").first())return json({success:false,message:"Staging access denied"},403);
  if(url.pathname==="/qa/snapshot"&&request.method==="POST"){
   const limits=await request.json(),out={};
   for(const t of tables){
    const max=limits[t]??(await env.DB.prepare("SELECT coalesce(max(id),0) AS n FROM "+t).first()).n;
    if(!Number.isSafeInteger(max)||max<0)return json({success:false},400);
    const rows=(await env.DB.prepare("SELECT * FROM "+t+" WHERE id<=? ORDER BY id").bind(max).all()).results;
    out[t]={max,count:rows.length,hash:await hex(JSON.stringify(rows)),total:(await env.DB.prepare("SELECT count(*) AS n FROM "+t).first()).n};
   }
   out.foreignKeys=(await env.DB.prepare("PRAGMA foreign_key_check").all()).results.length;
   return json(out);
  }
  const path=url.pathname.replace(/^\/qa\/api\//,"");
  if(!/^\/qa\/api\//.test(url.pathname)||!(/^(auth\/login|employee\/(login|me|change-password)|public\/enquiries|admin\/employees(?:\/\d+\/(permissions|status))?|(?:admin|employee)\/crm\/(?:leads(?:\/\d+\/(?:assignment|status|activities|followups(?:\/\d+)?|quotations(?:\/\d+\/versions)?|booking))?|reports|profitability|bookings))$/.test(path)))return json({success:false},404);
  const secrets={SESSION_SECRET:await hex(key+":admin"),EMPLOYEE_SESSION_SECRET:await hex(key+":employee"),EMPLOYEE_PASSWORD_PEPPER:await hex(key+":pepper"),EMPLOYEE_RATE_SECRET:await hex(key+":rate")};
  const headers=new Headers({"Content-Type":"application/json","Origin":"https://admin.travellpartner.in","CF-Connecting-IP":"192.0.2.33"});
  if(request.headers.has("Authorization"))headers.set("Authorization",request.headers.get("Authorization"));
  const method=request.method,body=["GET","HEAD"].includes(method)?undefined:await request.text();
  return actual.fetch(new Request("https://fixture.invalid/api/"+path+url.search,{method,headers,body}),{DB:env.DB,ADMIN_EMAIL:"phase2b-admin@example.invalid",ADMIN_PASSWORD:"Synthetic-only-admin",...secrets});
 }catch(e){return json({success:false,message:"Staging guard or harness failed",reason:String(e.message).slice(0,200)},500)}
}};

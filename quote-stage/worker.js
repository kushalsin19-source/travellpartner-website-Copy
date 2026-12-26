import actual from "../travellpartner_website_starter/worker.js";
import {PERMISSIONS} from "../travellpartner_website_starter/employee-permissions.js";
const hash=async v=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v)))].map(n=>n.toString(16).padStart(2,"0")).join("");
const json=(b,s=200,headers={})=>Response.json(b,{status:s,headers:{"Cache-Control":"no-store",...headers}});
const page=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Employee permissions · isolated staging</title><style>body{font:16px system-ui;background:#f3f7fa;color:#0b2d5b;max-width:900px;margin:40px auto;padding:20px}form,section{background:white;border:1px solid #ccdbe6;border-radius:12px;padding:24px;margin:16px 0}input,button,a{font:inherit;padding:10px}input{width:90%;display:block;margin:10px 0}button{background:#0b2d5b;color:white;border:0;border-radius:8px;margin:3px}a{display:inline-block}#status,#checks{white-space:pre-wrap}[hidden]{display:none!important}</style><h1>Employee permissions staging</h1><p>Only synthetic records in the isolated staging database. No production credentials, customer data, payment transfers or messages.</p><form id="setup"><label>Staging access key<input id="key" type="password" required autocomplete="off"></label><button>Prepare synthetic test accounts</button></form><p id="status" role="status"></p><section id="links" hidden><h2>Test accounts ready</h2><button id="run">Run hosted API validation</button><button id="full">Use fully granted employee</button><button id="restricted">Use restricted employee</button><a href="/employee/">Employee workspace</a><a href="/employee/crm.html">Assigned leads</a><a href="/admin/employees.html">Super Admin permissions</a><a href="/admin/crm.html">Super Admin CRM</a><p id="checks" role="status"></p></section><script type="module" src="/qa-stage-client.js"></script></html>`;
const secure=k=>"quote_stage_key="+encodeURIComponent(k)+"; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict";
export default {async fetch(req,env){
 const u=new URL(req.url),p=u.pathname;
 if(p==="/"&&req.method==="GET")return new Response(page,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow"}});
 if(!p.startsWith("/api/")&&!p.startsWith("/qa/"))return env.ASSETS.fetch(req);
 try{
  const cookie=req.headers.get("Cookie")?.match(/(?:^|;\s*)quote_stage_key=([^;]+)/)?.[1];
  const key=req.headers.get("X-Smoke-Key")||(cookie?decodeURIComponent(cookie):"");
  if(key.length<32||key.length>128||!await env.DB.prepare("SELECT marker FROM qa_phase2b_access WHERE marker='phase2b-hosted-only' AND access_key=?").bind(key).first()||!await env.DB.prepare("SELECT 1 AS ok FROM qa_stage_guard LIMIT 1").first())return json({success:false,message:"Isolated staging access denied"},403);
  const email="employee-permissions-stage@example.invalid",password=await hash(key+":stage-admin-password");
  const runtime={DB:env.DB,ADMIN_EMAIL:email,ADMIN_PASSWORD:password,SESSION_SECRET:await hash(key+":admin"),EMPLOYEE_SESSION_SECRET:await hash(key+":employee"),EMPLOYEE_PASSWORD_PEPPER:await hash(key+":pepper"),EMPLOYEE_RATE_SECRET:await hash(key+":rate")};
  const call=async(path,method="GET",body,token)=>{const h=new Headers({"Content-Type":"application/json","Origin":"https://admin.travellpartner.in","CF-Connecting-IP":"192.0.2.40"});if(token)h.set("Authorization","Bearer "+token);const r=await actual.fetch(new Request("https://fixture.invalid/api/"+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)}),runtime),d=await r.json();if(!r.ok||!d.success)throw Error(path+" returned "+r.status+" "+(d.message||""));return d};
  if(p==="/qa/bootstrap"&&req.method==="POST"){
   const adminToken=(await call("auth/login","POST",{email,password})).token,tag=crypto.randomUUID().slice(0,12);
   // Only use stage database and create missing synthetic catalogue tables, never production.
   await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS destinations(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,slug TEXT,description TEXT,image_url TEXT,status TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS packages(id INTEGER PRIMARY KEY AUTOINCREMENT,destination_id INTEGER REFERENCES destinations(id),title TEXT,slug TEXT,description TEXT,category TEXT,duration TEXT,price REAL,offer_price REAL,image_url TEXT,status TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS package_details(package_id INTEGER PRIMARY KEY REFERENCES packages(id),gallery TEXT,highlights TEXT,itinerary TEXT,hotels TEXT,inclusions TEXT,exclusions TEXT,faqs TEXT,payment_policy TEXT,cancellation_policy TEXT,seo_title TEXT,seo_description TEXT,featured INTEGER,updated_at TEXT DEFAULT CURRENT_TIMESTAMP)")
   ]);
   // If the previous synthetic destination fixture was name/id-only, add exact fields needed by the catalogue.
   const columns=(await env.DB.prepare("PRAGMA table_info(destinations)").all()).results.map(x=>x.name);
   for(const c of ["slug","description","image_url","status","created_at"])if(!columns.includes(c))await env.DB.prepare("ALTER TABLE destinations ADD COLUMN "+c+" TEXT").run();
   async function employee(n,permissions){
    const mail="staff-"+tag+"-"+n+"@example.invalid",original=crypto.randomUUID()+"!Aa",revised=crypto.randomUUID()+"!Bb",id=(await call("admin/employees","POST",{name:"Synthetic Staff QA "+n+" "+tag,email:mail,password:original},adminToken)).employee.id;
    await call("admin/employees/"+id+"/permissions","PUT",{permissions},adminToken);await call("admin/employees/"+id+"/status","PUT",{active:true},adminToken);
    const first=(await call("employee/login","POST",{email:mail,password:original})).token;await call("employee/change-password","POST",{currentPassword:original,newPassword:revised},first);
    return {id,token:(await call("employee/login","POST",{email:mail,password:revised})).token,mail,password:revised}
   }
   const full=await employee(1,PERMISSIONS),limited=await employee(2,["leads.view_assigned"]);
   return json({success:true,adminToken,tag,full,limited},200,{"Set-Cookie":secure(key)});
  }
  if(!p.startsWith("/api/"))return json({success:false},404);
  // A stage-only gateway, never forwards to production. Actual Worker authenticates each request.
  if(!/^\/api\/(?:auth\/(?:login|me)|employee\/(?:login|me|change-password|(?:packages|destinations)(?:\/.*)?)|admin\/employees(?:\/.*)?|(?:admin|employee)\/crm\/.*|public\/(?:packages|destinations)(?:\/\d+\/details)?)$/.test(p))return json({success:false,message:"Not enabled in staging"},404);
  if(p.startsWith("/api/public/")&&req.method!=="GET")return json({success:false},405);
  const headers=new Headers({"Content-Type":"application/json","Origin":"https://admin.travellpartner.in","CF-Connecting-IP":"192.0.2.40"});if(req.headers.has("Authorization"))headers.set("Authorization",req.headers.get("Authorization"));
  return actual.fetch(new Request("https://fixture.invalid"+p+u.search,{method:req.method,headers,body:["GET","HEAD"].includes(req.method)?undefined:await req.text()}),runtime);
 }catch(e){return json({success:false,message:"Isolated staging request failed: "+String(e.message).slice(0,200)},500)}
}};

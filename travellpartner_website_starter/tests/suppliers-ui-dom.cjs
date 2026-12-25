// Frontend interaction test using an isolated simulated DOM and mock API, no live calls.
const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const html=fs.readFileSync(__dirname+"/../admin/suppliers.html","utf8"),src=fs.readFileSync(__dirname+"/../admin/suppliers.js","utf8");
class E{
 constructor(tag){this.tagName=tag;this.children=[];this.textContent="";this.value="";this.checked=false;this.attributes={};this.hidden=false;this.disabled=false;this.open=false;this.listeners={};this.style={};}
 append(...x){this.children.push(...x)} replaceChildren(...x){this.children=x}
 setAttribute(k,v){this.attributes[k]=v} addEventListener(k,v){this.listeners[k]=v}
 dispatch(k){return this.listeners[k]?.({preventDefault(){}})} showModal(){this.open=true} close(){this.open=false}
 focus(){} scrollIntoView(){}
}
const date=new Date(Date.now()+19800000).toISOString().slice(0,10),snapshot=x=>structuredClone(x);
const fixture={id:10,booking_code:"TP-BK-000010",customer_name:"Sample customer",destination:"Bali",departure_date:date,total_minor:10700000,net_sales_minor:10000000,cost_minor:0,scheduled_minor:0,paid_minor:0,outstanding_minor:0,unallocated_minor:0,overdue_minor:0,due_7_minor:0,service_count:0,planned_count:0,cost_version:0,costing_reviewed:0,estimated_contribution_minor:null,estimated_margin_percent:null};
function setup({noBookings=false,deny=false}={}){
 const ids=[...html.matchAll(/<([a-z\d]+)[^>]*\bid="([^"]+)"[^>]*>/gi)].map(m=>[m[2],m[1],m[0]]);
 const elements=Object.fromEntries(ids.map(([id,tag,txt])=>{const e=new E(tag);e.hidden=/\shidden(?:\s|>)/.test(txt);return [id,e]}));
 let supplier=[],b=snapshot(fixture),services=[],saveCount=0,history=[],rejectOnce=false;
 const response=(data,status=200)=>({ok:status===200,status,json:async()=>snapshot(data)});
 const api=async(input,request)=>{
  const u=new URL(input),path=u.pathname.replace("/api/admin/crm/","");
  assert.equal(request.headers.Authorization,"Bearer simulated");
  if(deny)return response({success:false},403);
  if(request.method==="GET"){
   if(path==="suppliers")return response({success:true,suppliers:supplier,next_after:null});
   if(path==="supplier-bookings")return response({success:true,bookings:noBookings?[]:[b],next_after:null});
   if(path==="supplier-bookings/10")return response({success:true,booking:b,services,history});
  }
  if(rejectOnce){rejectOnce=false;return response({success:false,message:"Conflict — reload record."},409)}
  const body=JSON.parse(request.body);saveCount++;
  if(path==="suppliers"){assert.equal(body.name,"Sample DMC");assert.deepEqual(body.destinations,["Bali","Thailand"]);supplier=[{...body,id:1,revision:1,committed_minor:0,paid_minor:0,outstanding_minor:0}];return response({success:true});}
  if(path==="supplier-bookings/10/services"){assert.equal(body.supplier_id,1);assert.equal(body.cost_minor,8000000);services=[{...body,id:1,case_id:10,supplier_name:"Sample DMC",supplier_active:1,revision:1,installments:[]}];b={...b,cost_minor:body.cost_minor,outstanding_minor:body.cost_minor,unallocated_minor:body.cost_minor,service_count:1,cost_version:1,estimated_contribution_minor:2000000,estimated_margin_percent:20};return response({success:true});}
  if(path==="supplier-bookings/10/services/1/installments"){assert.equal(body.amount_minor,3000000);services[0].installments=[{...body,id:1,revision:1,paid_minor:0,balance_minor:3000000,voided_at:null,payments:[]}];b.scheduled_minor=3000000;b.unallocated_minor=5000000;b.due_7_minor=3000000;return response({success:true});}
  if(path==="supplier-bookings/10/services/1/installments/1/payments"){assert.equal(body.amount_minor,2000000);assert.equal(body.already_paid,true);assert.equal(body.reference,"TX-001");const i=services[0].installments[0];i.payments=[{...body,id:1,voided_at:null}];i.paid_minor=2000000;i.balance_minor=1000000;b.paid_minor=2000000;b.outstanding_minor=6000000;b.due_7_minor=1000000;history=[{entity_type:"payment",entity_id:1,action:"recorded",summary:"Payment recorded",created_at:date,actor:"admin"}];return response({success:true});}
  if(path==="supplier-bookings/10/review"){assert.equal(body.reviewed,1);assert.equal(body.cost_version,1);b.costing_reviewed=1;return response({success:true});}
  throw Error("Unexpected request: "+path);
 };
 const ctx=vm.createContext({document:{getElementById:id=>elements[id],createElement:tag=>new E(tag)},window:{addEventListener(){}},location:{href:"https://test.invalid/admin/suppliers.html"},sessionStorage:{getItem:()=>"simulated"},URL,Date,Intl,confirm:()=>true,fetch:api,console});
 const run=code=>vm.runInContext(code,ctx);run(src);
 return {run,$:id=>elements[id],saveCount:()=>saveCount,conflict:()=>{rejectOnce=true},deny:()=>{deny=true}};
}
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const x=setup();await flush();assert.equal(x.$("workspace").hidden,false);assert.equal(x.$("bookingRows").children.length,1);assert.match(x.$("supplierEmpty").textContent,/No suppliers/);
 x.$("addSupplier").onclick();assert.equal(x.$("editor").open,true);
 x.run('editing.controls.name.el.value="Sample DMC";editing.controls.destinations.el.value="Bali, Thailand"');
 await x.run('submitEditor({preventDefault(){}})');assert.equal(x.$("editor").open,false);assert.equal(x.$("supplierRows").children.length,1);
 x.$("supplierSearch").value="Thailand";x.$("supplierSearch").dispatch("input");assert.equal(x.$("supplierRows").children.length,1);
 x.$("bookingTab").onclick();assert.equal(x.$("bookingPane").hidden,false);await x.run("openBooking(10)");
 assert.match(x.$("detailTitle").textContent,/TP-BK-000010/);
 x.run("openService(current.booking,null)");x.run('editing.controls.description.el.value="DMC handling";editing.controls.cost_minor.el.value="80000.00";editing.controls.status.el.value="confirmed";editing.controls.confirmation_ref.el.value="CONF-01"');
 await x.run('submitEditor({preventDefault(){}})');assert.equal(x.run("current.booking.cost_minor"),8000000);
 x.run("openSchedule(current.booking,current.services[0],null)");x.run('editing.controls.amount_minor.el.value="30000"');
 await x.run('submitEditor({preventDefault(){}})');assert.equal(x.run("current.booking.scheduled_minor"),3000000);
 x.run("openPayment(current.booking,current.services[0],current.services[0].installments[0])");x.run('editing.controls.amount_minor.el.value="20000";editing.controls.reference.el.value="TX-001";editing.controls.already_paid.el.checked=true');
 x.conflict();await x.run('submitEditor({preventDefault(){}})');assert.equal(x.$("editor").open,true);assert.match(x.$("editorMessage").textContent,/Conflict/);
 await x.run('submitEditor({preventDefault(){}})');assert.equal(x.run("current.booking.paid_minor"),2000000);
 x.run("openReview(current.booking)");x.run("editing.controls.confirm.el.checked=true");await x.run('submitEditor({preventDefault(){}})');assert.equal(x.run("current.booking.costing_reviewed"),1);
 assert.throws(()=>x.run('parseAmount("1e5")'),/amount/);assert.throws(()=>x.run('parseAmount("0")'),/positive/);
 assert.equal(x.saveCount(),5);x.deny();await x.run("load()");assert.equal(x.$("workspace").hidden,true);assert.equal(x.$("detailBody").children.length,0);assert.match(x.$("message").textContent,/Super Admin/);
 const empty=setup({noBookings:true});await flush();assert.equal(empty.$("workspace").hidden,false);assert.match(empty.$("bookingEmpty").textContent,/No confirmed live/);
 console.log("PASS: supplier directory, destination filter, cost form, schedule, manual payment, conflict retry, costing review, access cleanup, empty state.");
})().catch(e=>{console.error(e);process.exitCode=1});

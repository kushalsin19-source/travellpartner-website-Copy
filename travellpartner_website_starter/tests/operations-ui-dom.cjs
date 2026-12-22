// Dependency-free DOM interaction tests for the frontend (no production network calls).
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const html=fs.readFileSync(__dirname+"/../admin/operations.html","utf8");
const script=fs.readFileSync(__dirname+"/../admin/operations.js","utf8");
class Element {
 constructor(tag){this.tagName=tag;this.children=[];this.textContent="";this.value="";this.hidden=false;this.style={};this.listeners={};this.attributes={};this.disabled=false;}
 append(...x){this.children.push(...x);}
 replaceChildren(...x){this.children=[...x];}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,cb){this.listeners[k]=cb;}
 dispatch(k){this.listeners[k]?.({preventDefault(){}});}
 focus(){}
 scrollIntoView(){}
}
const TASKS=["hotels","transport","driver","vouchers","briefing","departure","completion","feedback"];
const date=new Date(Date.now()+19800000).toISOString().slice(0,10);
function setup(role="admin"){
  const initial={revision:0,start_date:date,end_date:"",tasks:Object.fromEntries(TASKS.map(k=>[k,{status:"pending",notes:""}])),internal_notes:"",stage:"not_started",pretrip_done:0,pretrip_total:5};
  let op=structuredClone(initial),saves=0,failNext=false,deny=false;
  const identifiers=[...html.matchAll(/<([a-z\d]+)[^>]*\bid="([^"]+)"[^>]*>/gi)].map(m=>[m[2],m[1],m[0]]);
  const elements=Object.fromEntries(identifiers.map(([id,tag,src])=>{const e=new Element(tag);e.hidden=/\shidden(?:\s|>)/.test(src);return [id,e]}));
  const fixture={id:1,lead_id:1,booking_code:"TP-BK-000001",customer_name:"Test customer",destination:"Bali",travel_date:date,lead_status:"confirmed",assigned_employee:"Employee A",quotation_title:"Bali 5N / 6D",version:1,total_minor:2500000,received_minor:500000,pending_minor:0,balance_minor:2000000,pretrip_total:5};
  const second={...fixture,id:2,booking_code:"TP-BK-000002",customer_name:"Test customer two",destination:"Kerala",assigned_employee:"Employee B",balance_minor:0,stage:"completed",pretrip_done:5,start_date:"2020-01-01",end_date:"2020-01-06"};
  const booking=()=>({...fixture,stage:op.stage,pretrip_done:op.pretrip_done,start_date:op.start_date,end_date:op.end_date,revision:op.revision});
  const details=()=>({success:true,booking:booking(),operation:structuredClone(op),quotation:{duration:"5N / 6D",accommodation:[{hotel:"Test hotel",city:"Ubud",check_in:date,rooms:[{room_type:"Deluxe",quantity:1,meal_plan:"Breakfast"}]}],transportation:[{service:"Airport pickup",from:"Airport",to:"Test hotel",mode:"Private"}],itinerary_days:[{day:1,title:"Arrival",description:"Airport transfer"}]},history:op.revision?[{revision:op.revision,actor:"admin",created_at:"2026-12-21 10:00:00",summary:"Hotel confirmations updated"}]:[]});
  const response=(obj,status=200)=>({ok:status===200,status,json:async()=>structuredClone(obj)});
  const fetch=async(url,req)=>{
    const u=new URL(url);
    assert.ok(u.pathname.startsWith("/api/"+role+"/crm/operations"));
    assert.equal(req.headers.Authorization,"Bearer local-test-"+role);
    if(deny)return response({success:false},403);
    const detail=u.pathname.endsWith("/1");
    if(!detail)return response({success:true,bookings:role==="employee"?[booking()]:[booking(),second],next_after:null});
    if(req.method==="PUT"){
      saves++;
      if(failNext){failNext=false;return response({success:false,message:"Refresh before saving again."},409)}
      const b=JSON.parse(req.body);assert.equal(b.revision,op.revision);
      assert.equal(b.tasks.hotels.status,"done");assert.equal(b.tasks.hotels.notes,"HTL-123");
      op={...op,...b,revision:op.revision+1,stage:"preparing",pretrip_done:1,updated_at:"2026-12-21 10:00:00",updated_by:role};
      return response({success:true,revision:op.revision});
    }
    return response(details());
  };
  const context=vm.createContext({window:{addEventListener(){}},document:{getElementById:id=>elements[id],createElement:tag=>new Element(tag)},location:{href:"https://test.invalid/operations.html"+(role==="employee"?"?role=employee&case=1":"")},sessionStorage:{getItem:key=>key==="travellpartner_"+role+"_token"?"local-test-"+role:null},Date,Intl,URL,URLSearchParams,confirm:()=>true,fetch,console});
  vm.runInContext(script,context);
  return {context,elements,$:id=>elements[id],run:code=>vm.runInContext(code,context),saveCount:()=>saves,fail:()=>{failNext=true},deny:()=>{deny=true}};
}
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const x=setup();await flush();
 assert.equal(x.$("workspace").hidden,false);assert.equal(x.$("rows").children.length,2);
 x.$("search").value="Kerala";x.$("search").dispatch("input");assert.equal(x.$("rows").children.length,1);
 x.$("clear").onclick();assert.equal(x.$("rows").children.length,2);
 x.$("paymentFilter").value="due";x.$("paymentFilter").dispatch("change");assert.equal(x.$("rows").children.length,1);
 x.$("clear").onclick();x.$("rows").children[0].children.at(-1).children[0].onclick();await flush();
 assert.equal(x.$("detailBody").hidden,false);assert.match(x.$("detailTitle").textContent,/TP-BK-000001/);
 assert.match(x.$("paymentNotice").textContent,/read-only/);assert.match(x.$("travelDocumentsDetailLink").href,/travel-documents.html\?case=1/);
 assert.ok(x.$("quoteContext").children.some(c=>c.children.some(d=>d.textContent.includes("Test hotel"))));
 x.run('taskInputs.hotels.select.value="done";taskInputs.hotels.notes.value="HTL-123"');
 x.$("operationForm").dispatch("input");assert.equal(x.$("preTripProgress").textContent,"1 / 5");assert.equal(x.$("unsaved").hidden,false);
 await x.run('save({preventDefault(){}})');
 assert.equal(x.saveCount(),1);assert.equal(x.$("detailMessage").textContent,"Operations checklist saved.");
 assert.equal(x.run("taskInputs.hotels.notes.value"),"HTL-123");assert.equal(x.$("unsaved").hidden,true);
 assert.equal(x.$("history").children.length,1);
 x.$("internalNotes").value="Unsaved draft";x.$("operationForm").dispatch("input");x.fail();
 await x.run('save({preventDefault(){}})');assert.equal(x.$("detailMessage").textContent,"Refresh before saving again.");assert.equal(x.$("internalNotes").value,"Unsaved draft");assert.equal(x.$("unsaved").hidden,false);
 x.deny();await x.run("load()");
 assert.equal(x.$("workspace").hidden,true);assert.equal(x.$("detailBody").hidden,true);assert.equal(x.$("internalNotes").value,"");assert.equal(x.$("rows").children.length,0);
 const y=setup("employee");await flush();await flush();
 assert.equal(y.$("listScope").textContent,"Only trips assigned to you.");assert.equal(y.$("rows").children.length,1);assert.equal(y.$("detailBody").hidden,false);assert.match(y.$("backHome").href,/employee/);assert.match(y.$("travelDocumentsDetailLink").href,/role=employee/);
 console.log("PASS: list, filters, detail, quotation, task inputs, save, history, save conflict, revoked access cleanup, employee route, deep link.");
})().catch(e=>{console.error(e);process.exitCode=1});

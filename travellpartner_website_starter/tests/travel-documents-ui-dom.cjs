// Simulated DOM test; no live customer records or network.
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const html=fs.readFileSync(__dirname+"/../admin/travel-documents.html","utf8"),source=fs.readFileSync(__dirname+"/../admin/travel-documents.js","utf8");
class E{
 constructor(tag){this.tag=tag;this.textContent="";this.value="";this.children=[];this.dataset={};this.hidden=false;this.disabled=false;this.attrs={};}
 append(...children){this.children.push(...children)}
 replaceChildren(...children){this.children=[...children]}
 setAttribute(k,v){this.attrs[k]=v}
 scrollIntoView(){}
 querySelector(selector){if(selector===".paper-logo"){const walk=e=>e.className==="paper-logo"?e:e.children.map(walk).find(Boolean);return walk(this)}return null}
}
const txt=e=>[e.textContent,...e.children.map(txt)].join(" ");
const seed={start_date:"2027-01-10",end_date:"2027-01-13",travellers:"2 adults",emergency_contact:"Support phone",guest_notes:"Guest instructions",hotels:[{city:"Goa",hotel:"Synthetic Hotel",address:"Address",check_in:"2027-01-10",check_out:"2027-01-13",rooms:"1 Deluxe · Breakfast",reference:"",contact:"Hotel support",notes:""}],transport:[{service:"Airport pickup",mode:"Private",from:"Airport",to:"Hotel",date:"2027-01-10",time:"15:30",vehicle:"Sedan",meeting_point:"Gate",reference:"",contact:"Driver contact",notes:""}],activities:[],itinerary:[{date:"2027-01-10",title:"Arrival",description:"Arrival and transfer",overnight:"Goa",meals:"Breakfast",transfer:"Private"}],itinerary_text:""};
const booking={case_id:1,booking_code:"TP-BK-SYNTH",customer_name:"Synthetic guest",destination:"Goa",quote_version:2,company:{name:"Travellpartner",phone:"Support phone",email:"support@example.invalid",website:"https://example.invalid"}};
function setup({employee=false,empty=false,missing=false}={}){
 const role=employee?"employee":"admin",elements=Object.fromEntries([...html.matchAll(/<([a-z\d]+)[^>]*\bid="([^"]+)"[^>]*>/gi)].map(m=>{const e=new E(m[1]);e.hidden=/\shidden(?:\s|>)/.test(m[0]);return [m[2],e]}));
 elements.docType.value="combined";let revisions=[],prints=0,requests=0,deny=0,conflict=false;
 const result=(status,data)=>({ok:status<400,status,json:async()=>structuredClone(data)});
 async function fetch(url,opts){
  requests++;const u=new URL(url),path=u.pathname.replace("/api/"+role+"/crm/travel-documents","");assert.equal(opts.headers.Authorization,"Bearer synthetic");assert.ok(u.pathname.startsWith("/api/"+role+"/crm/travel-documents"));
  if(deny)return result(deny,{success:false});
  const current=revisions.at(-1)||null;
  if(!path)return result(200,{success:true,bookings:empty?[]:[{id:1,booking_code:booking.booking_code,customer_name:booking.customer_name,destination:booking.destination,travel_date:seed.start_date,revision:current?.revision,status:current?.status}],next_after:null});
  if(path==="/1"&&opts.method==="GET")return result(200,{success:true,booking,seed:current?null:seed,current,history:revisions.slice().reverse().map(({snapshot,...r})=>r),history_next:null});
  if(path==="/1"&&opts.method==="POST"){
   if(conflict){conflict=false;return result(409,{success:false,message:"Revision changed. Reload before saving."})}
   const b=JSON.parse(opts.body);assert.equal(b.base_revision,revisions.length);assert.ok(b.status!=="final"||b.review_confirmed);
   const r={revision:revisions.length+1,status:b.status,reason:b.reason,created_by:role,created_at:"2026-12-22",snapshot:{booking,document:b.document}};revisions.push(r);return result(201,{success:true,revision:r.revision,status:r.status});
  }
  const m=path.match(/^\/1\/revisions\/(\d+)$/);if(m)return result(200,{success:true,document:revisions[Number(m[1])-1],is_latest:Number(m[1])===revisions.length});
  return result(404,{success:false})
 }
 const ctx=vm.createContext({document:{getElementById:id=>elements[id],createElement:tag=>new E(tag),createTextNode:t=>{const e=new E("#text");e.textContent=t;return e}},window:{addEventListener(){},print(){prints++}},location:{href:"https://fixture.invalid/admin/travel-documents.html"+(employee?"?role=employee&case=1":"")},sessionStorage:{getItem:k=>k==="travellpartner_"+role+"_token"&&!missing?"synthetic":null},URL,URLSearchParams,structuredClone,Date,Intl,confirm:()=>true,prompt:()=>"Synthetic reason",fetch,console});
 const run=code=>vm.runInContext(code,ctx);run(source);return {run,$:id=>elements[id],revisions:()=>revisions,deny:n=>{deny=n},conflict:()=>{conflict=true},prints:()=>prints,requests:()=>requests}
}
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const x=setup();await flush();assert.equal(x.$("workspace").hidden,false);assert.equal(x.$("rows").children.length,1);
 await x.run("openBooking(1)");assert.equal(x.$("detailBody").hidden,false);assert.match(x.$("detailTitle").textContent,/TP-BK-SYNTH/);assert.equal(x.$("previewLatest").disabled,true);
 await x.run('save("draft")');assert.equal(x.run("current.current.revision"),1);assert.equal(x.$("previewLatest").disabled,false);
 await x.run("openPreview(1)");assert.match(txt(x.$("paper")),/DRAFT — NOT FOR TRAVEL/);assert.equal(x.$("app").hidden,true);x.$("closePreview").onclick();
 x.run('active="hotels";section()');assert.match(txt(x.$("sectionFields")),/Hotel confirmation reference/);
 x.run('draft.hotels[0].reference="HTL-SYNTH";draft.activities.push({name:"Synthetic Tour",date:"2027-01-10",time:"10:00",location:"Meeting point",reference:"ACT-SYNTH",contact:"Guide",notes:""});setDirty(true)');
 x.conflict();await x.run('save("final")');assert.match(x.$("detailMessage").textContent,/Revision changed/);assert.equal(x.run("draft.hotels[0].reference"),"HTL-SYNTH");assert.equal(x.run("dirty"),true);
 await x.run('save("final")');assert.equal(x.run("current.current.revision"),2);assert.equal(x.revisions()[0].snapshot.document.hotels[0].reference,"");assert.equal(x.revisions()[1].snapshot.document.hotels[0].reference,"HTL-SYNTH");
 for(const [kind,expected] of [["combined",/Hotel vouchers[\s\S]*Transport vouchers[\s\S]*Activity vouchers[\s\S]*Travel itinerary/],["confirmation",/Booking confirmation/],["hotels",/HTL-SYNTH/],["transport",/Driver contact/],["activities",/ACT-SYNTH/],["itinerary",/Arrival and transfer/]]){
  x.$("docType").value=kind;await x.run("openPreview(2)");assert.match(txt(x.$("paper")),expected);assert.match(txt(x.$("paper")),/Support phone/);assert.doesNotMatch(txt(x.$("paper")),/DRAFT — NOT FOR TRAVEL|HISTORICAL REVISION|Synthetic reason|created_by|supplier_cost/);await x.run("print()");x.$("closePreview").onclick();
 }
 assert.equal(x.prints(),6);x.$("docType").value="combined";await x.run("openPreview(1)");assert.match(txt(x.$("paper")),/HISTORICAL REVISION — NOT CURRENT/);assert.match(txt(x.$("paper")),/DRAFT — NOT FOR TRAVEL/);
 x.deny(401);await x.run("print()");assert.equal(x.$("workspace").hidden,true);assert.equal(x.$("paper").children.length,0);assert.equal(x.prints(),6);
 const y=setup({employee:true});await flush();await flush();assert.match(y.$("home").href,/employee/);assert.equal(y.$("detailBody").hidden,false);assert.match(y.$("operationsLink").href,/role=employee/);
 const z=setup({empty:true});await flush();assert.equal(z.$("empty").hidden,false);
 const n=setup({missing:true});await flush();assert.equal(n.requests(),0);assert.equal(n.$("workspace").hidden,true);
 console.log("PASS: document editor, draft/final, conflict, six preview and print controls, history watermark, employee deep link, empty state, and session protection.");
})().catch(e=>{console.error(e);process.exitCode=1});

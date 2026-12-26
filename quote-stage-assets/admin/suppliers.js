import {staffAccess} from "../employee/staff-access.js";
const staff=await staffAccess(["suppliers.view_company", "suppliers.manage_company", "suppliers.payments_company"]);
"use strict";
const $=id=>document.getElementById(id);
const base="https://travellpartner-phase2b-api-staging.kushalsin19.workers.dev/api/"+staff.role+"/crm/";
const SUPPLIER_TYPES=["DMC","Hotel","Transport","Flight","Ferry / Rail","Activity","Visa","Insurance","Other"];
const SERVICE_TYPES=["DMC package","Accommodation","Transport","Flights","Ferry / Rail","Sightseeing / Activity","Visa","Insurance","Other"];
const MODES=[["upi","UPI"],["bank_transfer","Bank transfer"],["card","Card"],["cash","Cash"],["other","Other"]];
const now=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
const money=n=>n===null||n===undefined?"—":new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(n/100);
const amt=n=>Number.isSafeInteger(n)?(n/100).toFixed(2):"";
const parseAmount=value=>{const s=String(value).trim();if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(s))throw Error("Enter an INR amount with up to two decimal places.");const [whole,dec=""]=s.split(".");const n=Number(whole)*100+Number(dec.padEnd(2,"0"));if(!Number.isSafeInteger(n)||n<=0||n>100000000000)throw Error("Enter a positive amount within the allowed limit.");return n;};
const labelDate=v=>v||"—";
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e;};
function statusText(e,text,cls="notice"){e.textContent=text||"";e.hidden=!text;e.className=cls;}
function btn(label,onclick,cls="secondary small-btn"){const e=node("button",label,cls);e.type="button";e.onclick=onclick;if(staff.employee){const isPayment=/^(Record payment|Void payment record)$/.test(label),isWrite=isPayment||/^(Edit|\+ Add|\+ Schedule|Void|Reopen costing|Mark costing)/.test(label);if(isWrite&&!staff.has(isPayment?"suppliers.payments_company":"suppliers.manage_company"))e.hidden=true;}return e;}
function pill(text,cls=""){return node("span",text,"pill "+cls);}
function stat(parent,label,value){const d=node("div");d.append(node("span",label,"muted small"),node("strong",value));parent.append(d);}
let suppliers=[],bookings=[],current=null,loading=false,busy=false,detailSeq=0,editing=null,editorDirty=false,tab="master";
function discardEditor(){return !busy&&(!editorDirty||confirm("Discard unsaved changes?"));}
function closeEditor(force=false){if(!force&&!discardEditor())return;editing=null;editorDirty=false;$("editorFields").replaceChildren();statusText($("editorMessage"),"");if($("editor").open)$("editor").close();}
function clearDetail(){detailSeq++;current=null;$("bookingDetail").hidden=true;$("detailBody").hidden=true;$("detailBody").replaceChildren();$("detailTitle").textContent="Booking ledger";$("detailSub").textContent="";statusText($("detailMessage"),"");}
function clearSensitive(){suppliers=[];bookings=[];closeEditor(true);clearDetail();for(const id of ["metrics","supplierRows","bookingRows"] )$(id).replaceChildren();$("workspace").hidden=true;$("refresh").hidden=true;}
async function req(path,method="GET",body){
 const token=sessionStorage.getItem(staff.tokenKey);if(!token){const e=Error("Session missing. Please sign in as Super Admin.");e.status=401;throw e;}
 const response=await fetch(base+path,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},cache:"no-store",body:body===undefined?undefined:JSON.stringify(body)});
 let data;try{data=await response.json()}catch{data={}}
 if(!response.ok||!data.success){const e=Error(data.message||"Supplier management is unavailable.");e.status=response.status;throw e;}return data;
}
function handleError(e,target=$("message")){if(e.status===401||e.status===403){clearSensitive();statusText($("message"),e.status===401?"Session expired or missing. Sign in through the Admin dashboard.":"Supplier permission required.","error");}else statusText(target,e.message||"Unable to load supplier management.","error");}
async function pages(path,key){const out=[];let after=0;do{const d=await req(path+"?after="+after);if(!Array.isArray(d[key]))throw Error("Invalid server response.");out.push(...d[key]);if(d.next_after!==null&&(!Number.isSafeInteger(d.next_after)||d.next_after<=after))throw Error("Invalid pagination.");after=d.next_after;}while(after!==null);return out;}
function renderMetrics(){
 $("metrics").replaceChildren();const sum=k=>bookings.reduce((n,b)=>n+(b[k]||0),0);
 const metrics=[["Active suppliers",suppliers.filter(s=>s.active===1).length],["Supplier cost committed",money(sum("cost_minor"))],["Supplier payments recorded",money(sum("paid_minor"))],["Supplier outstanding",money(sum("outstanding_minor"))],["Overdue supplier payments",money(sum("overdue_minor"))],["Due within 7 days",money(sum("due_7_minor"))],["Unscheduled supplier cost",money(sum("unallocated_minor"))]];
 for(const [l,v] of metrics){const e=node("div",undefined,"metric");e.append(node("span",l),node("strong",v));$("metrics").append(e);}
}
function setTab(name){tab=name;$("masterPane").hidden=name!=="master";$("bookingPane").hidden=name!=="booking";$("masterTab").setAttribute("aria-selected",String(name==="master"));$("bookingTab").setAttribute("aria-selected",String(name==="booking"));}
function matches(q,values){return !q||values.some(v=>String(v??"").toLowerCase().includes(q));}
function renderSuppliers(){
 const q=$("supplierSearch").value.trim().toLowerCase(),type=$("supplierType").value,status=$("supplierStatus").value;
 const list=suppliers.filter(s=>matches(q,[s.name,s.contact_person,s.email,s.phone,...s.destinations])&&(!type||s.supplier_type===type)&&(!status||String(s.active)===status)).sort((a,b)=>a.name.localeCompare(b.name));
 $("supplierRows").replaceChildren();
 for(const s of list){
  const row=node("tr"),name=node("td");name.append(node("strong",s.name),node("div","#"+s.id,"muted small"));
  const contact=node("td");for(const v of [s.contact_person,s.phone,s.email].filter(Boolean))contact.append(node("div",v));if(!contact.children.length)contact.textContent="—";
  const active=node("td");active.append(pill(s.active?"Active":"Inactive",s.active?"green":""));
  const action=node("td");action.append(btn("Edit",()=>openSupplier(s)));
  row.append(name,node("td",s.supplier_type),node("td",s.destinations.join(", ")||"—"),contact,node("td",money(s.committed_minor),"money"),node("td",money(s.outstanding_minor),"money"),active,action);$("supplierRows").append(row);
 }
 $("supplierEmpty").hidden=list.length>0;$("supplierEmpty").textContent=suppliers.length?"No suppliers match the filters.":"No suppliers added yet. Select Add supplier.";
 $("supplierCount").textContent=list.length+" of "+suppliers.length+" suppliers";
}
function costingStatus(b){return !b.service_count?"missing":b.costing_reviewed?"reviewed":"draft";}
function renderBookings(){
 const q=$("bookingSearch").value.trim().toLowerCase(),cost=$("costFilter").value,pay=$("payFilter").value;
 const list=bookings.filter(b=>matches(q,[b.booking_code,b.customer_name,b.destination])&&(!cost||costingStatus(b)===cost)&&(!pay||(pay==="overdue"?b.overdue_minor>0:pay==="due"?b.due_7_minor>0:pay==="outstanding"?b.outstanding_minor>0:pay==="unallocated"?b.unallocated_minor>0:b.service_count>0&&b.outstanding_minor===0)));
 $("bookingRows").replaceChildren();
 for(const b of list){
  const row=node("tr"),name=node("td");name.append(node("strong",b.booking_code),node("div",b.customer_name,"small muted"));
  const outstanding=node("td");outstanding.append(node("strong",money(b.outstanding_minor),b.outstanding_minor?"negative":"positive"));
  if(b.overdue_minor)outstanding.append(node("div",money(b.overdue_minor)+" overdue","small negative"));
  if(b.unallocated_minor)outstanding.append(node("div",money(b.unallocated_minor)+" unscheduled","small muted"));
  const contribution=node("td");contribution.append(node("strong",money(b.estimated_contribution_minor),b.estimated_contribution_minor<0?"negative":"money"));
  if(b.estimated_margin_percent!==null)contribution.append(node("div",b.estimated_margin_percent+"% · "+(b.costing_reviewed?"reviewed estimate":"draft estimate"),"small muted"));
  const status=node("td");status.append(pill(!b.service_count?"No costs":b.costing_reviewed?"Reviewed":"Draft",b.costing_reviewed?"green":"amber"));
  const action=node("td");action.append(btn("Open ledger",()=>openBooking(b.id)));
  row.append(name,node("td",b.destination||"—"),node("td",labelDate(b.departure_date)),node("td",money(b.cost_minor),"money"),node("td",money(b.paid_minor),"money"),outstanding,contribution,status,action);$("bookingRows").append(row);
 }
 $("bookingEmpty").hidden=list.length>0;$("bookingEmpty").textContent=bookings.length?"No confirmed bookings match the filters.":"No confirmed live bookings yet. Supplier costs can be linked once a genuine booking is confirmed.";
 $("bookingCount").textContent=list.length+" of "+bookings.length+" confirmed live bookings";
}
async function load(preserve=false){
 if(loading)return false;loading=true;$("refresh").disabled=true;statusText($("message"),"Loading supplier records and confirmed bookings…");
 try{
  [suppliers,bookings]=await Promise.all([pages("suppliers","suppliers"),pages("supplier-bookings","bookings")]);
  $("workspace").hidden=false;$("refresh").hidden=false;renderMetrics();renderSuppliers();renderBookings();statusText($("message"),"");
  if(preserve&&current&&!bookings.some(b=>b.id===current.booking.id))clearDetail();return true;
 }catch(e){clearSensitive();handleError(e);return false}finally{loading=false;$("refresh").disabled=false}
}
function field(f){
 const l=node("label",f.label,f.wide?"wide":"");let e;
 if(f.kind==="checkbox"){l.className="check wide";l.textContent="";e=node("input");e.type="checkbox";e.checked=Boolean(f.value);l.append(e,node("span",f.label));}
 else if(f.kind==="select"){e=node("select");for(const item of f.options){const [v,label]=Array.isArray(item)?item:[item,item];const o=node("option",label);o.value=String(v);e.append(o);}e.value=String(f.value??"");l.append(e);}
 else {e=node(f.kind==="textarea"?"textarea":"input");if(f.kind!=="textarea")e.type=f.kind||"text";e.value=f.value??"";if(f.max)e.maxLength=f.max;if(f.kind==="amount"){e.type="text";e.inputMode="decimal";}l.append(e);}
 e.id="field-"+f.key;e.required=Boolean(f.required);e.setAttribute("aria-label",f.label);if(f.placeholder)e.placeholder=f.placeholder;if(f.help)l.append(node("span",f.help,"field-help"));$("editorFields").append(l);return e;
}
function openEditor(title,description,fields,submit,saveLabel="Save"){
 if(busy||editing)return;
 $("editorTitle").textContent=title;$("editorDescription").textContent=description;$("editorFields").replaceChildren();statusText($("editorMessage"),"");
 const controls={};for(const f of fields)controls[f.key]={el:field(f),kind:f.kind};
 editing={controls,submit};editorDirty=false;$("editorSubmit").textContent=saveLabel;$("editor").showModal();
}
const f=(key,label,value="",kind="text",props={})=>({key,label,value,kind,...props});
function openSupplier(s){
 const v=s||{};openEditor(s?"Edit supplier":"Add supplier","Maintain contact details and destinations. Inactive suppliers remain in existing booking history but cannot be selected for new costs.",[
 f("name","Supplier name",v.name,"text",{required:true,max:200,wide:true}),
 f("supplier_type","Supplier type",v.supplier_type||"DMC","select",{options:SUPPLIER_TYPES}),
 f("active","Status",String(v.active??1),"select",{options:[["1","Active"],["0","Inactive"]]}),
 f("destinations","Destinations served",(v.destinations||[]).join(", "),"textarea",{wide:true,max:7600,help:"Separate multiple destinations by commas or new lines."}),
 f("contact_person","Contact person",v.contact_person,"text",{max:150}),f("phone","Phone / WhatsApp",v.phone,"tel",{max:80}),
 f("email","Email",v.email,"email",{max:254,wide:true}),f("notes","Internal notes",v.notes,"textarea",{wide:true,max:4000})
 ],async values=>{await req("suppliers"+(s?"/"+s.id:""),s?"PUT":"POST",{...values,active:Number(values.active),destinations:values.destinations.split(/[,\n]/).map(d=>d.trim()).filter(Boolean),...(s?{revision:s.revision}:{})});return null;});
}
function openService(b,s){
 const v=s||{},active=suppliers.filter(x=>x.active===1).sort((a,b)=>a.name.localeCompare(b.name));
 if(!s&&!active.length){statusText($("detailMessage"),"Add an active supplier in Supplier directory before recording a cost.","error");return;}
 const fields=[];
 if(!s)fields.push(f("supplier_id","Supplier",String(active[0].id),"select",{options:active.map(a=>[String(a.id),a.name+" · "+a.supplier_type]),wide:true}));
 fields.push(f("service_type","Service",v.service_type||"DMC package","select",{options:SERVICE_TYPES}),f("status","Confirmation status",v.status||"planned","select",{options:[["planned","Planned"],["confirmed","Confirmed"]]}),f("description","Service details",v.description,"text",{required:true,max:500,wide:true}),f("cost_minor","Agreed supplier cost (₹)",amt(v.cost_minor),"amount",{required:true,help:"Record total supplier cost in INR."}),f("service_date","Service date",v.service_date,"date"),f("confirmation_ref","Supplier confirmation reference",v.confirmation_ref,"text",{max:200,wide:true,help:"Required when marking confirmed."}),f("notes","Internal notes",v.notes,"textarea",{wide:true,max:4000}));
 openEditor(s?"Edit cost · "+s.supplier_name:"Add supplier cost","Record a cost commitment for this booking. You may schedule advance and balance payments after saving.",fields,async values=>{await req("supplier-bookings/"+b.id+"/services"+(s?"/"+s.id:""),s?"PUT":"POST",{...values,cost_minor:parseAmount(values.cost_minor),...(s?{revision:s.revision}:{supplier_id:Number(values.supplier_id)})});return b.id;});
}
function openSchedule(b,s,i){
 const remaining=s.cost_minor-s.installments.filter(x=>!x.voided_at&&(!i||x.id!==i.id)).reduce((n,x)=>n+x.amount_minor,0);
 openEditor(i?"Edit payment schedule":"Schedule supplier payment","Allocate an installment within the remaining cost commitment ("+money(remaining)+"). Recorded payments cannot be reduced below their paid amount.",[
 f("label","Installment label",i?.label||"Advance","text",{required:true,max:150}),f("due_date","Due date",i?.due_date||now(),"date",{required:true}),f("amount_minor","Amount (₹)",amt(i?.amount_minor??remaining),"amount",{required:true})
 ],async values=>{await req("supplier-bookings/"+b.id+"/services/"+s.id+"/installments"+(i?"/"+i.id:""),i?"PUT":"POST",{...values,amount_minor:parseAmount(values.amount_minor),...(i?{revision:i.revision}:{})});return b.id;});
}
function openPayment(b,s,i){
 openEditor("Record supplier payment","Record a payment that has already been made outside the CRM. This does not send money to the supplier. Unpaid scheduled balance: "+money(i.balance_minor)+".",[
 f("amount_minor","Amount paid (₹)",amt(i.balance_minor),"amount",{required:true}),f("paid_on","Payment date",now(),"date",{required:true}),f("mode","Payment mode","bank_transfer","select",{options:MODES}),f("reference","Transaction / receipt reference","","text",{required:true,max:200}),f("notes","Payment notes","","textarea",{wide:true,max:2000}),f("already_paid","I confirm this payment has already been made.",false,"checkbox",{required:true})
 ],async values=>{await req("supplier-bookings/"+b.id+"/services/"+s.id+"/installments/"+i.id+"/payments","POST",{...values,amount_minor:parseAmount(values.amount_minor)});return b.id;},"Record payment");
}
function openVoid(b,path,title,description,revision){
 openEditor(title,description,[f("reason","Reason for correction","","textarea",{wide:true,required:true,max:1000})],async v=>{await req(path,"PUT",{reason:v.reason,...(revision?{revision}: {})});return b.id;},"Void record");
}
function openReview(b){
 const flag=b.costing_reviewed?0:1;
 openEditor(flag?"Review booking costing":"Reopen booking costing",flag?"Confirm all supplier costs have been recorded and checked. Contribution remains an estimate, not accounting profit.":"Mark the costs as draft for further corrections.",[f("confirm",flag?"I have checked the complete set of confirmed supplier costs.":"I want to reopen costing for edits.",false,"checkbox",{required:true})],async v=>{if(!v.confirm)throw Error("Confirm the review action.");await req("supplier-bookings/"+b.id+"/review","PUT",{reviewed:flag,cost_version:b.cost_version});return b.id;},flag?"Mark reviewed":"Reopen costing");
}
function renderDetail(data){
 current=data;const b=data.booking;const body=$("detailBody");body.replaceChildren();
 $("detailTitle").textContent=b.booking_code+" — "+b.customer_name;$("detailSub").textContent=[b.destination,labelDate(b.departure_date)].join(" · ");
 const summary=node("div",undefined,"summarygrid");
 for(const [l,v] of [["Net sales (quote, ex recorded taxes)",money(b.net_sales_minor)],["Recorded supplier costs",money(b.cost_minor)],["Supplier paid",money(b.paid_minor)],["Supplier outstanding",money(b.outstanding_minor)],["Unscheduled cost",money(b.unallocated_minor)],["Estimated contribution",money(b.estimated_contribution_minor)],["Estimated margin",b.estimated_margin_percent===null?"—":b.estimated_margin_percent+"%"]])stat(summary,l,v);
 body.append(summary);
 const info=node("p",b.net_sales_minor===null?"Tax breakdown unavailable in this accepted quote; contribution cannot be calculated.":b.costing_reviewed?"Costing reviewed. Contribution remains an estimate.":"Draft costing — record and confirm all supplier costs before relying on the estimated contribution.","notice small");body.append(info);
 const actions=node("div",undefined,"row");actions.append(btn("+ Add supplier cost",()=>openService(b,null),"teal"),pill(!b.service_count?"No costs":b.costing_reviewed?"Costing reviewed":"Costing draft",b.costing_reviewed?"green":"amber"));
 const review=btn(b.costing_reviewed?"Reopen costing":"Mark costing reviewed",()=>openReview(b));review.disabled=!b.costing_reviewed&&(b.planned_count>0||b.service_count===0);actions.append(review);body.append(actions);
 if(!data.services.length)body.append(node("p","No supplier costs for this booking yet.","empty"));
 for(const s of data.services){
  const card=node("article",undefined,"service"),heading=node("div",undefined,"row between"),left=node("div");left.append(node("h3",s.supplier_name),node("p",s.service_type+" · "+s.description,"notes muted"));const right=node("div",undefined,"row");
  right.append(pill(s.status==="voided"?"Voided":s.status==="confirmed"?"Confirmed":"Planned",s.status==="confirmed"?"green":s.status==="voided"?"red":"amber"));if(!s.supplier_active)right.append(pill("Supplier inactive"));heading.append(left,right);card.append(heading);
  card.append(node("p",["Cost "+money(s.cost_minor),s.confirmation_ref?"Ref "+s.confirmation_ref:"",s.service_date?"Service "+s.service_date:""].filter(Boolean).join(" · "),"money notes"));
  if(s.notes)card.append(node("p",s.notes,"notes small muted"));if(s.void_reason)card.append(node("p","Voided: "+s.void_reason,"notes small negative"));
  const active=s.status!=="voided",scheduled=s.installments.filter(i=>!i.voided_at).reduce((n,i)=>n+i.amount_minor,0);
  if(active){const r=node("div",undefined,"row");r.append(btn("Edit cost",()=>openService(b,s)));const schedule=btn("+ Schedule instalment",()=>openSchedule(b,s,null));schedule.disabled=scheduled>=s.cost_minor;r.append(schedule);const v=btn("Void cost",()=>openVoid(b,"supplier-bookings/"+b.id+"/services/"+s.id+"/void","Void supplier cost","Voiding is permitted only when all active instalments have been voided. History is retained.",s.revision),"danger small-btn");v.disabled=s.installments.some(i=>!i.voided_at);r.append(v);card.append(r);}
  for(const i of s.installments){
   const item=node("div",undefined,"subcard"),top=node("div",undefined,"row between");const title=node("div");title.append(node("h4",i.label),node("p","Due "+i.due_date+" · Scheduled "+money(i.amount_minor)+" · Recorded "+money(i.paid_minor)+" · Balance "+money(i.balance_minor),"small"));
   top.append(title,pill(i.voided_at?"Voided":i.balance_minor===0?"Paid":i.due_date<now()?"Overdue":"Pending",i.voided_at?"red":i.balance_minor===0?"green":"amber"));item.append(top);
   if(i.void_reason)item.append(node("p","Voided: "+i.void_reason,"small negative notes"));
   if(active&&!i.voided_at){
    const row=node("div",undefined,"row");row.append(btn("Edit schedule",()=>openSchedule(b,s,i)));
    const p=btn("Record payment",()=>openPayment(b,s,i),"teal small-btn");p.disabled=i.balance_minor<=0;row.append(p);
    const v=btn("Void schedule",()=>openVoid(b,"supplier-bookings/"+b.id+"/services/"+s.id+"/installments/"+i.id+"/void","Void schedule","A schedule can be voided only when it has no non-voided payment records.",i.revision),"danger small-btn");v.disabled=i.paid_minor>0;row.append(v);item.append(row);
   }
   for(const p of i.payments){
    const row=node("div",undefined,"payment-row"),d=node("div");d.append(node("strong",money(p.amount_minor)+" · "+p.paid_on),node("div",p.mode+" · "+p.reference,"muted small"));
    if(p.notes)d.append(node("div",p.notes,"notes small"));if(p.voided_at)d.append(node("p","Voided ledger record: "+p.void_reason,"negative small notes"));row.append(d);
    if(active&&!i.voided_at&&!p.voided_at)row.append(btn("Void payment record",()=>openVoid(b,"supplier-bookings/"+b.id+"/services/"+s.id+"/installments/"+i.id+"/payments/"+p.id+"/void","Void payment record","This corrects the CRM ledger only. It does not refund money or reverse a bank transfer."),"danger small-btn"));
    item.append(row);
   }
   card.append(item);
  }
  body.append(card);
 }
 const history=node("details");history.append(node("summary","Recent change history"));for(const h of data.history){const d=node("div",undefined,"history");d.append(node("strong",h.entity_type+" #"+h.entity_id+" · "+h.action),node("p",h.created_at+" UTC · "+h.actor,"small muted"),node("p",h.summary,"small"));history.append(d);}if(!data.history.length)history.append(node("p","No changes recorded.","small muted"));body.append(history);body.hidden=false;statusText($("detailMessage"),"");
}
async function openBooking(id){
 setTab("booking");clearDetail();const seq=++detailSeq;$("bookingDetail").hidden=false;statusText($("detailMessage"),"Loading booking supplier ledger…");$("bookingDetail").scrollIntoView({behavior:"smooth",block:"start"});
 try{const data=await req("supplier-bookings/"+id);if(seq!==detailSeq)return;renderDetail(data);$("detailTitle").focus({preventScroll:true});}
 catch(e){if(seq===detailSeq)handleError(e,$("detailMessage"));}
}
async function submitEditor(event){
 event.preventDefault();if(!editing||busy)return;
 const snapshot=editing,values={};for(const [key,{el,kind}] of Object.entries(snapshot.controls))values[key]=kind==="checkbox"?el.checked:el.value;
 busy=true;$("editorSubmit").disabled=true;$("editorCancel").disabled=true;$("editorTopClose").disabled=true;
 try{
  const id=await snapshot.submit(values);closeEditor(true);
  const success=await load(true);if(success){if(id&&bookings.some(b=>b.id===id))await openBooking(id);statusText($("message"),"Saved successfully.","notice success");}
 }catch(e){handleError(e,$("editorMessage"));}
 finally{busy=false;$("editorSubmit").disabled=false;$("editorCancel").disabled=false;$("editorTopClose").disabled=false;}
}
for(const t of SUPPLIER_TYPES){const o=node("option",t);o.value=t;$("supplierType").append(o);}
for(const id of ["supplierSearch","supplierType","supplierStatus"])$(id).addEventListener(id==="supplierSearch"?"input":"change",renderSuppliers);
for(const id of ["bookingSearch","costFilter","payFilter"])$(id).addEventListener(id==="bookingSearch"?"input":"change",renderBookings);
$("masterTab").onclick=()=>setTab("master");$("bookingTab").onclick=()=>setTab("booking");
$("addSupplier").hidden=!staff.has("suppliers.manage_company");$("addSupplier").onclick=()=>openSupplier(null);$("refresh").onclick=()=>{if(!editing&&!busy){clearDetail();load()}};
$("closeDetail").onclick=()=>{if(!editing)clearDetail()};$("editorCancel").onclick=()=>$("editorTopClose").onclick();$("editorTopClose").onclick=()=>closeEditor();
$("editor").addEventListener("cancel",e=>{e.preventDefault();closeEditor()});$("editorForm").addEventListener("input",()=>{editorDirty=true});$("editorForm").addEventListener("change",()=>{editorDirty=true});$("editorForm").addEventListener("submit",submitEditor);
window.addEventListener("beforeunload",e=>{if(editorDirty){e.preventDefault();e.returnValue=""}});
load().then(ok=>{const id=Number(new URL(location.href).searchParams.get("case"));if(ok&&Number.isSafeInteger(id)&&id>0&&bookings.some(b=>b.id===id))openBooking(id);});

import {staffAccess} from "../employee/staff-access.js";
const staff=await staffAccess(["operations.view_assigned", "operations.manage_assigned"]);
"use strict";
const $ = id => document.getElementById(id);
const params = new URL(location.href).searchParams;
const employee = params.get("role") === "employee";
const role = employee ? "employee" : "admin";
const tokenKey = employee ? "travellpartner_employee_token" : "travellpartner_admin_token";
const base = "https://travellpartner-phase2b-api-staging.kushalsin19.workers.dev/api/" + role + "/crm/operations";
const TASKS = [
  ["hotels","Hotel confirmations",true,"Confirm all booked hotels / rooms and record supplier or hotel reference numbers, confirmation dates and any changes."],
  ["transport","Transport / DMC confirmations",true,"Confirm vehicles, transfers, sightseeing and DMC service references."],
  ["driver","Driver and vehicle details",true,"Record driver name, phone, vehicle number, pickup location and timing (if applicable)."],
  ["vouchers","Travel vouchers issued",false,"Record the voucher reference or file location, issue date and how it was shared. This records issuance, not generation or sending."],
  ["briefing","Customer briefing",false,"Record briefing date, contact method, duty contact, pickup details and important instructions."],
  ["departure","Trip started",false,"Confirm that the customer has actually started travelling."],
  ["completion","Trip completed",false,"Confirm the trip has ended and note any unresolved issues."],
  ["feedback","Feedback requested",true,"Note the review or feedback request, date, channel and response."],
];
const STATUS = {pending:"Pending",in_progress:"In progress",done:"Done",not_applicable:"Not applicable"};
const STAGE = {not_started:"Not started",preparing:"Preparing",ready:"Checklist complete",travelling:"Travelling",completed:"Completed"};
const money = n => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format((Number(n)||0)/100);
const now = () => new Date(Date.now()+19800000).toISOString().slice(0,10);
const datePlus = n => {const d=new Date(now()+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const dateLabel = date => date ? new Date(date+"T00:00:00Z").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}) : "Not set";
const stamp = value => {if(!value)return "";const d=new Date(value.includes("T")?value:value.replace(" ","T")+"Z");return Number.isNaN(d.getTime())?value:d.toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"})};
let records=[],current=null,dirty=false,saving=false,serial=0,loading=false,taskInputs={};
const node = (tag,text,cls) => {const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e};
function alertBox(element,text,type="info"){element.hidden=!text;element.textContent=text||"";element.className=type;}
function setDirty(value){dirty=value;$("unsaved").hidden=!value;}
function canDiscard(){return !saving&&(!dirty||confirm("Discard unsaved checklist changes?"))}
function clearDetail(){
  serial++;current=null;setDirty(false);$("detail").hidden=true;$("detailBody").hidden=true;
  $("detailTitle").textContent="Booking checklist";$("detailSubtitle").textContent="";$("paymentNotice").textContent="";$("supplierDetailRow").hidden=true;
  for(const id of ["quoteContext","history","tripInfo"])$(id).replaceChildren();
  for(const id of ["startDate","endDate","internalNotes"])$(id).value="";
  for(const {select,notes} of Object.values(taskInputs)){select.value="pending";notes.value="";}
  $("lastSaved").textContent="";alertBox($("detailMessage"),"");
}
function clearSensitive(){records=[];clearDetail();$("rows").replaceChildren();$("metrics").replaceChildren();$("workspace").hidden=true;}
async function request(suffix="",method="GET",body){
  const token=sessionStorage.getItem(tokenKey);
  if(!token){const err=new Error("Please sign in through the "+(employee?"employee workspace.":"admin dashboard."));err.status=401;throw err;}
  const r=await fetch(base+suffix,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store"});
  let data;try{data=await r.json()}catch{data={}}
  if(!r.ok||!data.success){const e=new Error(data.message||(r.status===404?"Operations is not available yet.":"Unable to access operations."));e.status=r.status;throw e;}
  return data;
}
function handleError(e,detail=false){
  if(e.status===401||e.status===403){clearSensitive();alertBox($("message"),e.status===401?"Session expired or missing. Please sign in again.":"Operations access unavailable. Contact your administrator.","alert");return;}
  alertBox(detail?$("detailMessage"):$("message"),e.message||"Unable to load operations.","alert");
}
function upcoming(b,days){return !!b.start_date&&b.start_date>=now()&&b.start_date<=datePlus(days)&&!["completed","travelling"].includes(b.stage)}
function renderList(){
  const soon=records.filter(x=>upcoming(x,7));
  const stats=[["Confirmed trips",records.length],["Departing in 7 days",soon.length],["Pre-trip pending",records.filter(x=>!["completed","travelling"].includes(x.stage)&&x.pretrip_done<x.pretrip_total).length],["Travelling",records.filter(x=>x.stage==="travelling").length],["Completed",records.filter(x=>x.stage==="completed").length],["Original customer balance (pre-refund)",money(records.reduce((sum,b)=>sum+b.balance_minor,0))]];
  $("metrics").replaceChildren();
  for(const [label,value] of stats){const card=node("div",undefined,"metric");card.append(node("span",label),node("strong",value));$("metrics").append(card);}
  const search=$("search").value.trim().toLowerCase(),stage=$("stageFilter").value,date=$("dateFilter").value,payment=$("paymentFilter").value;
  const filtered=records.filter(b=>(!search||[b.booking_code,b.customer_name,b.destination,b.assigned_employee].some(v=>String(v||"").toLowerCase().includes(search)))&&(!stage||b.stage===stage)&&(!date||(date==="soon"?upcoming(b,7):date==="month"?upcoming(b,30):date==="past"?b.start_date&&b.start_date<now():!b.start_date))&&(!payment||(payment==="due"?b.balance_minor>0:b.balance_minor<=0)));
  const priority = b => b.stage==="completed"?3:b.stage==="travelling"?0:b.start_date?1:2;
  filtered.sort((a,b)=>priority(a)-priority(b)||(a.start_date||"9999").localeCompare(b.start_date||"9999")||a.id-b.id);
  $("rows").replaceChildren();
  for(const b of filtered){
    const tr=node("tr");
    const identity=node("td");identity.append(node("strong",b.booking_code),node("span",b.customer_name||"—","muted small"));
    const dates=node("td");dates.append(node("span",dateLabel(b.start_date)),node("div",b.end_date?"To "+dateLabel(b.end_date):(!b.start_date&&b.travel_date?"Lead: "+b.travel_date:"Return not set"),"muted small"));
    const stageCell=node("td");stageCell.append(node("span",STAGE[b.stage]||b.stage,"pill "+b.stage));
    const progress=node("td");progress.append(node("span",b.pretrip_done+" / "+b.pretrip_total,"small"));
    const bar=node("div",undefined,"progress"),fill=node("span");fill.style.width=(100*b.pretrip_done/b.pretrip_total)+"%";bar.append(fill);progress.append(bar);
    const balance=node("td");balance.append(node("span",money(b.balance_minor),b.balance_minor>0?"due":"paid"));
    if(b.pending_minor>0)balance.append(node("div",money(b.pending_minor)+" pending verification","muted small"));
    const action=node("td"),button=node("button","Open checklist","table-action");button.type="button";button.onclick=()=>{if(canDiscard())openBooking(b.id)};action.append(button);
    tr.append(identity,node("td",b.destination||"—"),dates,node("td",b.assigned_employee||"Unassigned"),stageCell,progress,balance,action);$("rows").append(tr);
  }
  $("empty").hidden=filtered.length!==0;
  $("empty").textContent=records.length?"No confirmed trips match these filters.":"No confirmed live bookings yet. Trips appear here automatically after the booking advance is verified.";
  $("count").textContent=filtered.length+" of "+records.length+" confirmed live bookings";
}
async function load({preserveDetail=false}={}){
  if(loading)return;loading=true;$("refresh").disabled=true;alertBox($("message"),"Loading confirmed trips…");
  const list=[];
  try{
    let after=0;
    do{
      const data=await request("?after="+after);
      if(!Array.isArray(data.bookings))throw Error("Invalid operations response.");
      list.push(...data.bookings);
      if(data.next_after!==null&&(!Number.isSafeInteger(data.next_after)||data.next_after<=after)) throw Error("Invalid booking pagination.");
      after=data.next_after;
    }while(after!==null);
    records=list;$("workspace").hidden=false;$("listScope").textContent=employee?"Only trips assigned to you.":"All confirmed live bookings.";
    renderList();alertBox($("message"),"");
    if(preserveDetail&&current&&!records.some(b=>b.id===current.id))clearDetail();
  }catch(e){clearSensitive();handleError(e);}
  finally{loading=false;$("refresh").disabled=false;}
}
function makeTask([key,label,optional,help]){
  const task=node("div",undefined,"task"),caption=node("div");caption.append(node("span",label,"task-label"),node("span",help,"help"));
  const statusLabel=node("label","Status"),select=node("select");select.id="task-"+key+"-status";select.setAttribute("aria-label",label+" status");
  for(const [value,name] of Object.entries(STATUS)){if(!optional&&value==="not_applicable")continue;const opt=node("option",name);opt.value=value;select.append(opt);}
  statusLabel.append(select);
  const notesLabel=node("label","Details / reference","details"),notes=node("textarea");notes.id="task-"+key+"-notes";notes.maxLength=2000;notes.rows=2;notes.setAttribute("aria-label",label+" details");notes.placeholder="Add details or a reason if not applicable";
  notesLabel.append(notes);task.append(caption,statusLabel,notesLabel);taskInputs[key]={select,notes};return task;
}
function updateProgress(){
  const count=TASKS.slice(0,5).filter(([key])=>["done","not_applicable"].includes(taskInputs[key].select.value)).length;
  $("preTripProgress").textContent=count+" / 5";
  $("preTripProgress").className="pill "+(count===5?"ready":"");
}
function buildTasks(){for(const task of TASKS){(TASKS.indexOf(task)<5?$("preTripTasks"):$("postTripTasks")).append(makeTask(task));}}
function renderQuote(q){
  const box=$("quoteContext");box.replaceChildren();
  if(!q){box.append(node("p","Accepted quotation travel details are unavailable.","muted"));return;}
  const section=(title,items,legacy)=>{if(!items.length&&!legacy)return;const group=node("div",undefined,"quote-section");group.append(node("h3",title));for(const item of items){group.append(node("div",item,"quote-record"));}if(legacy)group.append(node("p",legacy));box.append(group);};
  if(q.duration||q.travel_date)box.append(node("p",[q.duration,q.travel_date].filter(Boolean).join(" · "),"muted"));
  section("Accommodation",(q.accommodation||[]).map(h=>[[h.hotel,h.city].filter(Boolean).join(" · "),[h.check_in,h.check_out].filter(Boolean).join(" to "),...(h.rooms||[]).map(r=>[r.quantity?r.quantity+" ×":"",r.room_type,r.meal_plan].filter(Boolean).join(" · ")),h.notes].filter(Boolean).join("\n")),q.hotels);
  section("Transportation",(q.transportation||[]).map(t=>[[t.service,t.date].filter(Boolean).join(" · "),[t.from,t.to].filter(Boolean).join(" → "),[t.mode,t.vehicle,t.pickup_time].filter(Boolean).join(" · "),t.notes].filter(Boolean).join("\n")),q.transfers);
  section("Itinerary",(q.itinerary_days||[]).map(d=>[["Day "+d.day,d.date,d.title].filter(Boolean).join(" · "),d.description].filter(Boolean).join("\n")),q.itinerary);
  if(!box.children.length)box.append(node("p","No detailed travel information was recorded in the accepted quotation.","muted"));
}
function renderHistory(items){
  $("history").replaceChildren();
  if(!items.length){$("history").append(node("p","No checklist changes yet.","muted"));return;}
  for(const h of items){const e=node("div",undefined,"history-entry");e.append(node("strong","Revision "+h.revision+" · "+h.actor+" · "+stamp(h.created_at)),node("p",h.summary));$("history").append(e);}
}
function renderDetail(data){
  const b=data.booking,op=data.operation;current={id:b.id,revision:op.revision};
  $("detailTitle").textContent=b.booking_code+" — "+(b.customer_name||"Customer");
  $("detailSubtitle").textContent=[b.destination,b.quotation_title+" · V"+b.version,b.assigned_employee||"Unassigned"].filter(Boolean).join(" | ");
  $("supplierDetailRow").hidden=employee;$("supplierDetailLink").href="suppliers.html?case="+encodeURIComponent(b.id);
  $("travelDocumentsDetailLink").href="travel-documents.html?"+new URLSearchParams({case:b.id,...(employee?{role:"employee"}:{})});
  $("tripInfo").replaceChildren();
  for(const [label,value] of [["Operations stage",STAGE[b.stage]],["Lead status",b.lead_status],["Package value",money(b.total_minor)],["Verified receipts",money(b.received_minor)],["Original balance (pre-refund)",money(b.balance_minor)]]){
    const e=node("div");e.append(node("span",label,"muted small"),node("strong",value));$("tripInfo").append(e);
  }
  $("paymentNotice").textContent=(b.balance_minor>0?"Original booking balance before refunds: "+money(b.balance_minor)+". ":"Gross verified receipts cover the original booking value before refunds. ")+"Confirm any recorded refunds with Super Admin before collection. "+(b.pending_minor>0?money(b.pending_minor)+" pending verification. ":"")+"Payment balances are read-only here; verify receipts in Booking management. Checklist completion does not change payment or booking status.";
  renderQuote(data.quotation);$("quoteDetails").open=false;
  $("startDate").value=op.start_date||"";$("endDate").value=op.end_date||"";$("internalNotes").value=op.internal_notes||"";
  for(const [key] of TASKS){taskInputs[key].select.value=op.tasks[key].status;taskInputs[key].notes.value=op.tasks[key].notes;}
  updateProgress();renderHistory(data.history||[]);
  $("lastSaved").textContent=op.updated_at?"Saved "+stamp(op.updated_at)+" by "+op.updated_by:"Not yet saved";
  $("detailBody").hidden=false;setDirty(false);
  alertBox($("detailMessage"),"");$("detailTitle").focus({preventScroll:true});
}
async function openBooking(id){
  clearDetail();const seq=++serial;$("detail").hidden=false;$("detailBody").hidden=true;$("detailTitle").textContent="Booking checklist";$("detailSubtitle").textContent="";alertBox($("detailMessage"),"Loading checklist…");$("detail").scrollIntoView({block:"start",behavior:"smooth"});
  try{const data=await request("/"+id);if(seq!==serial)return;renderDetail(data);}
  catch(e){if(seq===serial)handleError(e,true);}
}
async function save(e){if(!staff.has("operations.manage_assigned")){e.preventDefault();return;}
  e.preventDefault();if(!current||saving)return;const id=current.id,revision=current.revision;
  const tasks={};for(const [key] of TASKS)tasks[key]={status:taskInputs[key].select.value,notes:taskInputs[key].notes.value};
  const body={revision,start_date:$("startDate").value,end_date:$("endDate").value,internal_notes:$("internalNotes").value,tasks};
  saving=true;$("save").disabled=true;$("reloadDetail").disabled=true;$("close").disabled=true;$("refresh").disabled=true;alertBox($("detailMessage"),"Saving checklist…");
  try{
    const result=await request("/"+id,"PUT",body);setDirty(false);
    await load({preserveDetail:true});
    if(!$("workspace").hidden&&records.some(b=>b.id===id)){await openBooking(id);if(current?.id===id)alertBox($("detailMessage"),result.unchanged?"No changes to save.":"Operations checklist saved.","info success");}
  }catch(err){handleError(err,true);}
  finally{saving=false;$("save").disabled=false;$("reloadDetail").disabled=false;$("close").disabled=false;$("refresh").disabled=false;}
}
$("supplierLink").hidden=employee;
if(employee){$("travelDocumentsLink").href="travel-documents.html?role=employee";$("backHome").href="../employee/";$("backHome").textContent="← Employee workspace";$("backBookings").href="../employee/bookings.html";$("backBookings").textContent="My bookings";}
buildTasks();
for(const id of ["search","stageFilter","dateFilter","paymentFilter"])$(id).addEventListener(id==="search"?"input":"change",renderList);
$("clear").onclick=()=>{for(const id of ["search","stageFilter","dateFilter","paymentFilter"])$(id).value="";renderList()};
$("refresh").onclick=()=>{if(canDiscard()){clearDetail();load()}};
$("close").onclick=()=>{if(canDiscard())clearDetail()};
$("reloadDetail").onclick=()=>{if(current&&canDiscard())openBooking(current.id)};
$("operationForm").addEventListener("input",()=>{setDirty(true);updateProgress()});
$("operationForm").addEventListener("change",()=>{setDirty(true);updateProgress()});
$("save").hidden=!staff.has("operations.manage_assigned");$("operationForm").addEventListener("submit",save);
window.addEventListener("beforeunload",e=>{if(dirty){e.preventDefault();e.returnValue=""}});
load().then(()=>{const id=Number(params.get("case"));if(Number.isSafeInteger(id)&&id>0&&records.some(b=>b.id===id))openBooking(id);});

import {staffAccess} from "../employee/staff-access.js";
const staff=await staffAccess(["documents.view_assigned", "documents.manage_assigned"]);
"use strict";
const $=id=>document.getElementById(id),params=new URL(location.href).searchParams,employee=params.get("role")==="employee";
const api="https://travellpartner-phase2b-api-staging.kushalsin19.workers.dev/api/"+(employee?"employee":"admin")+"/crm/travel-documents";
const tokenKey=employee?"travellpartner_employee_token":"travellpartner_admin_token";
const node=(tag,txt,cls)=>{const el=document.createElement(tag);if(txt!==undefined)el.textContent=String(txt);if(cls)el.className=cls;return el};
const button=(label,fn)=>{const b=node("button",label,"secondary");b.type="button";b.onclick=fn;return b};
const dateLabel=v=>v?new Date(v+"T00:00:00Z").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}):"—";
const typeNames={combined:"Combined travel pack",confirmation:"Booking confirmation",hotels:"Hotel voucher",transport:"Transport voucher",activities:"Activity voucher",itinerary:"Final itinerary"};
const statusLabel=v=>v==="final"?"Finalized":v==="draft"?"Draft":"Not started";
const field=(key,label,max,type="text",wide=false)=>({key,label,max,type,wide});
const defs={
 overview:{label:"Booking details",fields:[field("start_date","Departure",10,"date"),field("end_date","Return",10,"date"),field("travellers","Travellers / guest names or count",1000,"textarea",true),field("emergency_contact","Guest emergency contact",300,"text",true),field("guest_notes","Guest-facing instructions",3000,"textarea",true)]},
 hotels:{label:"Hotels",title:"Hotel voucher",max:30,fields:[field("city","City",200),field("hotel","Hotel name",254),field("address","Hotel address",600,"textarea",true),field("check_in","Check-in",10,"date"),field("check_out","Check-out",10,"date"),field("rooms","Room category, quantity, occupancy and meal plan",6000,"textarea",true),field("reference","Hotel confirmation reference",200),field("contact","Hotel / guest contact",200),field("notes","Guest-facing instructions",1500,"textarea",true)]},
 transport:{label:"Transport",title:"Transport service",max:100,fields:[field("service","Service",100),field("mode","Mode (private / shared)",50),field("from","Pickup / origin",254),field("to","Drop / destination",254),field("date","Service date",10,"date"),field("time","Pickup time (local)",5,"time"),field("vehicle","Vehicle",200),field("reference","Confirmation reference",200),field("meeting_point","Meeting point",600,"textarea",true),field("contact","Driver / guest contact",200,"text",true),field("notes","Guest-facing instructions",1500,"textarea",true)]},
 activities:{label:"Activities",title:"Activity",max:100,fields:[field("name","Activity / ticket name",254),field("reference","Confirmation / ticket reference",200),field("date","Activity date",10,"date"),field("time","Activity time (local)",5,"time"),field("location","Meeting point / location",600,"textarea",true),field("contact","Guest contact",200,"text",true),field("notes","Guest-facing instructions",1500,"textarea",true)]},
 itinerary:{label:"Itinerary",title:"Day",max:90,fields:[field("date","Date",10,"date"),field("title","Day title",254),field("description","Day itinerary",6000,"textarea",true),field("overnight","Overnight stay",200),field("meals","Meals",100),field("transfer","Transfer type",100)]}
};
let current=null,draft=null,dirty=false,busy=false,cursor=null,historyCursor=null,serial=0,listSerial=0,active="overview",previewState=null,applied={q:"",status:""};
function notice(el,message="",kind=""){el.textContent=message;el.hidden=!message;el.className="notice "+kind}
function setDirty(value){dirty=value;$("saveState").textContent=value?"Unsaved changes":current?.current?"Saved revision "+current.current.revision:"Not saved yet"}
function confirmDiscard(){return !busy&&(!dirty||confirm("Discard unsaved travel document changes?"))}
function clearPreview(){previewState=null;$("preview").hidden=true;$("paper").replaceChildren();$("app").hidden=false;$("previewStatus").textContent=""}
function clearEditor(){serial++;current=null;draft=null;dirty=false;historyCursor=null;$("editor").hidden=true;$("detailBody").hidden=true;for(const id of ["bookingInfo","sectionFields","history"])$(id).replaceChildren();$("detailTitle").textContent="Travel document pack";$("detailSubtitle").textContent="";$("saveState").textContent="";notice($("detailMessage"));clearPreview()}
function clearAll(){listSerial++;clearEditor();$("workspace").hidden=true;$("rows").replaceChildren();cursor=null}
async function request(suffix="",method="GET",body){
 const token=sessionStorage.getItem(tokenKey);
 if(!token){const e=Error("Session expired or missing. Please sign in again.");e.status=401;throw e}
 const r=await fetch(api+suffix,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store"});
 let data={};try{data=await r.json()}catch{}
 if(!r.ok||!data.success){const e=Error(data.message||"Travel documents request failed (HTTP "+r.status+").");e.status=r.status;throw e}
 return data;
}
function handleError(e,detail=false){
 if(e.status===401||e.status===403){clearAll();notice($("message"),e.status===401?"Session expired or missing. Please sign in again.":"Travel documents access unavailable.","error");return}
 if(e.status===404&&detail){clearEditor();notice($("message"),"Booking or document no longer available. Refresh the list.","error");return}
 notice(detail?$("detailMessage"):$("message"),e.message||"Unable to load travel documents.","error")
}
function addRow(b){const tr=node("tr"),identity=node("td");identity.append(node("strong",b.booking_code),node("div",b.customer_name,"muted small"));
 const st=node("td");st.append(node("span",statusLabel(b.status),"pill "+(b.status||"")),node("div",b.revision?"Revision "+b.revision:"","muted small"));
 const action=node("td");action.append(button("Open pack",()=>openBooking(b.id)));
 tr.append(identity,node("td",b.destination||"—"),node("td",/^\d{4}-\d{2}-\d{2}$/.test(b.travel_date||"")?dateLabel(b.travel_date):b.travel_date||"—"),st,action);$("rows").append(tr)
}
async function load(reset=true){
 if(busy)return;const seq=++listSerial;$("refresh").disabled=true;$("more").disabled=true;
 try{
  if(reset){cursor=null;$("rows").replaceChildren();$("more").hidden=true;applied={q:$("search").value.trim(),status:$("filter").value}}
  const q=new URLSearchParams({after:cursor??0,...applied});
  const d=await request("?"+q);if(seq!==listSerial)return;
  if(d.next_after!==null&&d.next_after<=(cursor??0))throw Error("Invalid booking pagination.");
  d.bookings.forEach(addRow);cursor=d.next_after;$("more").hidden=cursor===null;$("empty").hidden=!!$("rows").children.length;$("workspace").hidden=false;notice($("message"))
 }catch(e){if(seq===listSerial){if(reset)$("rows").replaceChildren();handleError(e)}}finally{$("refresh").disabled=false;$("more").disabled=false}
}
function fieldControl(def,model,parent){
 const l=node("label",def.label,def.wide?"wide":"");let input=node(def.type==="textarea"?"textarea":"input");if(def.type!=="textarea")input.type=def.type;
 input.value=model[def.key]||"";if(!["date","time"].includes(def.type))input.maxLength=def.max;
 input.oninput=()=>{model[def.key]=input.value;setDirty(true)};l.append(input);parent.append(l);
}
function section(){
 const parent=$("sectionFields");parent.replaceChildren();const d=defs[active];
 for(const t of $("tabs").children)t.setAttribute("aria-selected",String(t.dataset.section===active));
 if(active==="overview"){const grid=node("div",undefined,"field-grid");d.fields.forEach(f=>fieldControl(f,draft,grid));parent.append(grid);return}
 if(active==="itinerary"){
  const l=node("div",undefined,"notice small");l.append(node("span","Use structured days or a free-text itinerary, not both."));parent.append(l);
  const grid=node("div",undefined,"field-grid");fieldControl(field("itinerary_text","Free-text itinerary (optional)",20000,"textarea",true),draft,grid);parent.append(grid);
 }
 const heading=node("div",undefined,"head-row");heading.append(node("h3",d.label),button("+ Add "+d.title.toLowerCase(),()=>{if(draft[active].length>=d.max)return;draft[active].push(Object.fromEntries(d.fields.map(f=>[f.key,""])));setDirty(true);section()}));parent.append(heading);
 if(!draft[active].length)parent.append(node("p","No "+d.label.toLowerCase()+" added.","muted small"));
 for(const [i,r] of draft[active].entries()){
  const box=node("div",undefined,"entry"),head=node("div",undefined,"head-row");
  head.append(node("h4",d.title+" "+(i+1)),button("Remove",()=>{if(confirm("Remove this entry from the draft?")){draft[active].splice(i,1);setDirty(true);section()}}));
  const grid=node("div",undefined,"field-grid");d.fields.forEach(f=>fieldControl(f,r,grid));box.append(head,grid);parent.append(box)
 }
}
function showHistory(rows,append=false){
 if(!append)$("history").replaceChildren();
 if(!rows.length&&!append)$("history").append(node("p","No saved document revisions.","muted small"));
 for(const h of rows){const x=node("div",undefined,"history-row"),info=node("div");info.append(node("strong","Revision "+h.revision+" · "+statusLabel(h.status)),node("div",h.created_at+" · "+h.created_by,"muted small"));if(h.reason)info.append(node("div",h.reason,"small"));
 x.append(info,button("Preview",()=>openPreview(h.revision)));$("history").append(x)}
}
function renderDetail(data){
 current=data;draft=structuredClone(data.current?.snapshot.document||data.seed);active="overview";
 $("detailTitle").textContent=data.booking.booking_code+" · Travel documents";$("detailSubtitle").textContent=data.booking.customer_name+" · "+data.booking.destination;
 const info=$("bookingInfo");info.replaceChildren();
 for(const [k,v] of [["Booking reference",data.booking.booking_code],["Customer",data.booking.customer_name],["Destination",data.booking.destination],["Accepted quote","Version "+data.booking.quote_version],["Document",statusLabel(data.current?.status)+(data.current?" · Rev "+data.current.revision:"")]]){
  const div=node("div");div.append(node("span",k),node("strong",v||"—"));info.append(div)
 }
 $("tabs").replaceChildren();for(const [key,def] of Object.entries(defs)){const b=button(def.label,()=>{active=key;section()});b.dataset.section=key;$("tabs").append(b)}
 $("docType").value="combined";setDirty(false);section();showHistory(data.history);historyCursor=data.history_next;$("moreHistory").hidden=historyCursor===null;
 $("previewLatest").disabled=!data.current;
 $("detailBody").hidden=false;
}
async function openBooking(id,force=false){
 if(!force&&!confirmDiscard())return;clearEditor();const seq=serial;$("editor").hidden=false;notice($("detailMessage"),"Loading travel documents…");
 try{const d=await request("/"+id);if(seq!==serial)return;renderDetail(d);notice($("detailMessage"));$("editor").scrollIntoView({behavior:"smooth",block:"start"})}catch(e){if(seq===serial)handleError(e,true)}
}
async function save(status){if(!staff.has("documents.manage_assigned"))return;
 if(!current||busy)return;
 if(status==="final"&&!confirm("Finalize this document pack? Confirm that the dates, services, supplier references and all guest-facing instructions have been reviewed. This does not send anything to the customer."))return;
 const reason=current.current?prompt("Enter the reason for this revision:"):"";
 if(reason===null)return;if(current.current&&!reason.trim()){notice($("detailMessage"),"Revision reason is required.","error");return}
 const id=current.booking.case_id,sequence=serial;busy=true;$("saveDraft").disabled=true;$("finalize").disabled=true;notice($("detailMessage"),"Saving revision…");
 try{
  await request("/"+id,"POST",{base_revision:current.current?.revision||0,status,reason,review_confirmed:status==="final",document:draft});
  if(sequence!==serial)return;
  dirty=false;
  await openBooking(id,true);
  if(current?.booking.case_id===id)notice($("detailMessage"),status==="final"?"Finalized revision saved. Preview and save PDF when ready.":"Draft saved.","success");
 }catch(e){if(sequence===serial)handleError(e,true)}finally{busy=false;$("saveDraft").disabled=false;$("finalize").disabled=false;load()}
}
async function moreHistory(){
 if(!current||historyCursor===null)return;const seq=serial,id=current.booking.case_id;$("moreHistory").disabled=true;
 try{const d=await request("/"+id+"/history?before="+historyCursor);if(seq!==serial)return;showHistory(d.history,true);historyCursor=d.history_next;$("moreHistory").hidden=historyCursor===null}catch(e){if(seq===serial)handleError(e,true)}finally{$("moreHistory").disabled=false}
}
function pair(parent,label,val){if(!val)return;const p=node("p");p.append(node("b",label+": "),document.createTextNode(String(val)));parent.append(p)}
function record(parent,heading,fields){const d=node("section",undefined,"record");d.append(node("h3",heading,"record-head"));for(const [key,v] of fields)pair(d,key,v);parent.append(d)}
function renderPaper(data,kind){
 const r=data.document,s=r.snapshot,b=s.booking,d=s.document,p=$("paper");
 if(kind!=="combined"&&kind!=="confirmation"&&!(kind==="itinerary"?(d.itinerary.length||d.itinerary_text):d[kind]?.length))throw Error("The selected document type has no saved entries. Choose another type.");
 p.replaceChildren();const header=node("div",undefined,"paper-top"),brand=node("div",undefined,"paper-brand");brand.append(document.createTextNode("TRAVELL"),node("span","PARTNER"));const left=node("div"),logo=node("img");logo.className="paper-logo";logo.alt="Travellpartner";logo.onload=()=>{brand.hidden=true};logo.onerror=()=>{logo.hidden=true;brand.hidden=false};logo.src="../images/brand-minimal.svg";left.append(brand,logo);const right=node("div",undefined,"doc-ref");right.append(node("div",b.booking_code+" · R"+r.revision),node("div","Saved "+r.created_at));header.append(left,right);p.append(header,node("h1",typeNames[kind],"title"));
 if(!data.is_latest)p.append(node("div","HISTORICAL REVISION — NOT CURRENT","watermark"));
 if(r.status!=="final")p.append(node("div","DRAFT — NOT FOR TRAVEL","watermark"));
 const sum=node("div",undefined,"paper-summary");pair(sum,"Lead guest",b.customer_name);pair(sum,"Destination",b.destination);pair(sum,"Trip dates",d.start_date&&d.end_date?dateLabel(d.start_date)+" – "+dateLabel(d.end_date):"Not yet confirmed");pair(sum,"Travellers",d.travellers);p.append(sum);
 if(kind==="confirmation"||kind==="combined"){p.append(node("h2","Booking summary"));pair(p,"Booking reference",b.booking_code);pair(p,"Accepted quotation","Version "+b.quote_version);if(d.hotels.length)pair(p,"Hotel stays",String(d.hotels.length));if(d.transport.length)pair(p,"Transport services",String(d.transport.length));if(d.activities.length)pair(p,"Activities",String(d.activities.length))}
 if((kind==="combined"||kind==="hotels")&&d.hotels.length){p.append(node("h2","Hotel vouchers"));for(const h of d.hotels)record(p,[h.hotel,h.city].filter(Boolean).join(" · ")||"Hotel",[
  ["Check-in",h.check_in?dateLabel(h.check_in):""],["Check-out",h.check_out?dateLabel(h.check_out):""],["Room / meal plan",h.rooms],["Confirmation reference",h.reference],["Address",h.address],["Guest contact",h.contact],["Instructions",h.notes]
 ])}
 if((kind==="combined"||kind==="transport")&&d.transport.length){p.append(node("h2","Transport vouchers"));for(const t of d.transport)record(p,t.service||"Transport",[
  ["Service date",t.date?dateLabel(t.date):""],["Pickup time (local)",t.time],["Mode",t.mode],["Route",[t.from,t.to].filter(Boolean).join(" → ")],["Vehicle",t.vehicle],["Meeting point",t.meeting_point],["Confirmation reference",t.reference],["Guest / driver contact",t.contact],["Instructions",t.notes]
 ])}
 if((kind==="combined"||kind==="activities")&&d.activities.length){p.append(node("h2","Activity vouchers"));for(const a of d.activities)record(p,a.name||"Activity",[
  ["Date",a.date?dateLabel(a.date):""],["Time (local)",a.time],["Meeting point",a.location],["Confirmation reference",a.reference],["Guest contact",a.contact],["Instructions",a.notes]
 ])}
 if((kind==="combined"||kind==="itinerary")&&(d.itinerary.length||d.itinerary_text)){p.append(node("h2","Travel itinerary"));for(const [i,day] of d.itinerary.entries())record(p,"Day "+(i+1)+(day.title?" · "+day.title:""),[
  ["Date",day.date?dateLabel(day.date):""],["Schedule",day.description],["Overnight",day.overnight],["Meals",day.meals],["Transfer",day.transfer]
 ]);if(d.itinerary_text)p.append(node("p",d.itinerary_text,"notes"))}
 if(d.guest_notes){p.append(node("h2","Important guest information"),node("p",d.guest_notes,"notes"))}
 const footer=node("div",undefined,"bottom");pair(footer,"Emergency contact",d.emergency_contact);pair(footer,"Travel partner",b.company.name);pair(footer,"Phone",b.company.phone);pair(footer,"Email",b.company.email);pair(footer,"Website",b.company.website);p.append(footer);
}
async function openPreview(rev){
 if(!current||busy)return;const id=current.booking.case_id,kind=$("docType").value,seq=serial;notice($("detailMessage"),"Loading saved revision…");
 try{const d=await request("/"+id+"/revisions/"+rev);if(seq!==serial)return;renderPaper(d,kind);previewState={id,rev,kind};$("app").hidden=true;$("preview").hidden=false;$("previewStatus").textContent="Print / Save as PDF uses the saved revision. No customer message is sent.";$("preview").scrollIntoView({block:"start"});notice($("detailMessage"))}catch(e){if(seq===serial)handleError(e,true)}
}
async function print(){
 if(!previewState)return;const state=previewState;$("print").disabled=true;
 try{const d=await request("/"+state.id+"/revisions/"+state.rev);if(previewState!==state)return;renderPaper(d,state.kind);const logo=$("paper").querySelector(".paper-logo");if(logo?.decode)await logo.decode().catch(()=>{});if(previewState===state)window.print()}catch(e){clearPreview();handleError(e,true)}finally{$("print").disabled=false}
}
if(employee){$("home").href="../employee/";$("home").textContent="← Employee workspace";$("operationsLink").href="operations.html?role=employee";$("bookingsLink").href="../employee/bookings.html"}
$("searchForm").onsubmit=e=>{e.preventDefault();load()};$("refresh").onclick=()=>load();$("more").onclick=()=>load(false);
$("editorForm").onsubmit=e=>e.preventDefault();$("closeEditor").onclick=()=>{if(confirmDiscard())clearEditor()};$("reloadEditor").onclick=()=>{if(current)openBooking(current.booking.case_id)};
$("saveDraft").hidden=$("finalize").hidden=!staff.has("documents.manage_assigned");$("saveDraft").onclick=()=>save("draft");$("finalize").onclick=()=>save("final");$("moreHistory").onclick=moreHistory;
$("previewLatest").onclick=()=>{if(current?.current)openPreview(current.current.revision)};$("closePreview").onclick=clearPreview;$("print").onclick=print;
window.addEventListener("beforeunload",e=>{if(dirty){e.preventDefault();e.returnValue=""}});
load().then(()=>{const id=Number(params.get("case"));if(Number.isSafeInteger(id)&&id>0&& !$("workspace").hidden)openBooking(id)});

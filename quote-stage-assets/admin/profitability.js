import {staffAccess} from "../employee/staff-access.js";
const staff=await staffAccess(["finance.profitability_company"]);
"use strict";
const $=id=>document.getElementById(id);
const API="https://travellpartner-phase2b-api-staging.kushalsin19.workers.dev/api/"+staff.role+"/crm/profitability",KEY=staff.tokenKey;
const dayNow=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
const addDays=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
const dateLabel=d=>d?new Date(d+"T00:00:00Z").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}):"—";
const monthLabel=m=>new Date(m+"-01T00:00:00Z").toLocaleDateString("en-IN",{month:"short",year:"numeric",timeZone:"UTC"});
const num=n=>n===null||n===undefined?"—":Number(n).toLocaleString("en-IN");
const money=n=>n===null||n===undefined?"—":new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:0,maximumFractionDigits:2}).format(n/100);
const pct=n=>n===null||n===undefined?"—":Number(n).toLocaleString("en-IN",{maximumFractionDigits:2})+"%";
const element=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e;};
let report=null,page=0,sequence=0,controller=null;
function notice(text="",error=false){const el=$("message");el.textContent=text;el.hidden=!text;el.className="notice"+(error?" error":"");}
function clear(){report=null;page=0;$("workspace").hidden=true;
 for(const id of ["confirmedMetrics","completedMetrics","trend","monthly","expenses","destinations","employees","bookings","confirmedIssues","completedIssues","confirmedCoverage","completedCoverage","range","basisLabel","page"])$(id).replaceChildren();}
function controls(enabled){for(const id of ["preset","from","to","basis","apply"])$(id).disabled=!enabled;}
function preset(value,today=dayNow()){
 const first=today.slice(0,7)+"-01";let from=first,to=today;
 if(value==="previous"){to=addDays(first,-1);from=to.slice(0,7)+"-01";}
 else if(value==="90")from=addDays(today,-89);
 else if(value==="6months"||value==="12months"){const d=new Date(first+"T00:00:00Z");d.setUTCMonth(d.getUTCMonth()-(value==="6months"?5:11));from=d.toISOString().slice(0,10);}
 else if(value==="custom")return;
 $("from").value=from;$("to").value=to;
}
function markEdited(){clear();notice("Filters changed. Apply filters to load the new report.");}
function metric(parent,label,value,raw,main=false,detail=""){
 const box=element("div",undefined,"metric"+(main?" main":""));box.append(element("span",label),element("strong",value,typeof raw==="number"&&raw<0?"negative":""));
 if(detail)box.append(element("small",detail));parent.append(box);
}
function summary(id,s,completed,d){
 const p=$(id);p.replaceChildren();
 const valid=s.reviewed_count>0,view=k=>valid?s[k]:null;
 metric(p,"Accepted booking value",money(s.booking_value_minor),s.booking_value_minor);
 metric(p,"Reviewed net sales",money(view("reviewed_net_sales_minor")),view("reviewed_net_sales_minor"));
 metric(p,"Reviewed supplier costs",money(view("reviewed_supplier_cost_minor")),view("reviewed_supplier_cost_minor"));
 metric(p,"Gross profit estimate",money(view("reviewed_gross_profit_minor")),view("reviewed_gross_profit_minor"),false,"Gross margin: "+pct(s.gross_margin));
 metric(p,"Booking-linked expenses",money(view("reviewed_direct_expenses_minor")),view("reviewed_direct_expenses_minor"));
 metric(p,"Reviewed contribution",money(view("reviewed_contribution_minor")),view("reviewed_contribution_minor"),!completed,"Contribution margin: "+pct(s.contribution_margin));
 if(completed){metric(p,"General business expenses",money(d.general_expenses_minor),d.general_expenses_minor,false,"Paid during selected period");
 metric(p,"Estimated operating result",money(d.estimated_operating_result_minor),d.estimated_operating_result_minor,true,d.estimated_operating_result_minor===null?"Awaiting complete records / no activity":"Operating margin: "+pct(d.estimated_operating_margin));}
}
function issues(id,s,undated,labels,completed){
 const el=$(id);el.replaceChildren();const parts=Object.entries(s.reasons).filter(([,n])=>n).map(([k,n])=>num(n)+" "+labels[k]);
 if(undated)parts.push(num(undated)+" "+(completed?"completed trip(s) without valid return date":"booking(s) without valid confirmation date")+" across all dates");
 if(parts.length){el.append(element("strong",completed?"Reconciliation required":"Estimate coverage is incomplete"),element("p",parts.join(" · ")),element("p","Excluded booking value in period: "+money(s.excluded_booking_value_minor)+". Recorded refunds on cohort bookings (all dates): "+money(s.recorded_refunds_minor)+"."));el.hidden=false;}
 else el.hidden=true;
}
const cell=(text,numeric=false,cls="")=>element("td",text,(numeric?"num ":"")+cls);
function table(id,headers,rows,empty="No matching records."){
 const p=$(id);p.replaceChildren();if(!rows.length){p.append(element("p",empty,"empty"));return;}
 const t=element("table"),head=element("thead"),tr=element("tr"),body=element("tbody");
 for(const [label,numeric] of headers){const th=element("th",label,numeric?"num":"");th.scope="col";tr.append(th);}
 head.append(tr);t.append(head);for(const cells of rows){const tr=element("tr");tr.append(...cells);body.append(tr);}t.append(body);p.append(t);
}
function renderTrend(rows){
 const p=$("trend");p.replaceChildren();const max=Math.max(1,...rows.map(r=>Math.abs(r.estimated_operating_result_minor??0)));
 for(const r of rows){const day=element("div",undefined,"trend-row"),track=element("div",undefined,"trend-track"),negative=element("div",undefined,"trend-half"),positive=element("div",undefined,"trend-half");track.setAttribute("aria-hidden","true");const v=r.estimated_operating_result_minor;if(v!==null){const fill=element("div",undefined,"trend-fill"+(v<0?" loss":""));fill.style.width=Math.max(0,Math.abs(v)/max*100)+"%";(v<0?negative:positive).append(fill);}track.append(negative,positive);day.append(element("span",monthLabel(r.month)),track,element("strong",money(v),v<0?"negative":""));p.append(day);}
 table("monthly",[["Month"],["Completed",true],["Reviewed",true],["Net sales¹",true],["Contribution¹",true],["General expenses",true],["Est. operating result",true]],
 rows.map(r=>[cell(monthLabel(r.month)),cell(num(r.count),true),cell(num(r.reviewed_count),true),cell(money(r.reviewed_count?r.reviewed_net_sales_minor:null),true),cell(money(r.reviewed_count?r.reviewed_contribution_minor:null),true,r.reviewed_contribution_minor<0?"negative":""),cell(money(r.general_expenses_minor),true),cell(money(r.estimated_operating_result_minor),true,r.estimated_operating_result_minor<0?"negative":"")]));
}
function groupTable(id,groups,heading){
 table(id,[[heading],["Reviewed / total",true],["Net sales¹",true],["Gross profit¹",true],["Contribution¹",true],["Margin¹",true]],groups.map(r=>[
 cell(r.label),cell(num(r.reviewed_count)+" / "+num(r.count),true),cell(money(r.reviewed_count?r.reviewed_net_sales_minor:null),true),cell(money(r.reviewed_count?r.reviewed_gross_profit_minor:null),true,r.reviewed_gross_profit_minor<0?"negative":""),cell(money(r.reviewed_count?r.reviewed_contribution_minor:null),true,r.reviewed_contribution_minor<0?"negative":""),cell(pct(r.contribution_margin),true,r.contribution_margin<0?"negative":"")]));
}
function bookingTable(){
 if(!report)return;
 const query=$("search").value.trim().toLowerCase(),status=$("status").value,sort=$("sort").value;
 const rows=report.details.bookings.filter(r=>(!query||[r.booking_code,r.destination,r.employee].some(x=>String(x).toLowerCase().includes(query)))&&(status==="all"||(status==="reviewed"?r.eligible:!r.eligible)));
 rows.sort((a,b)=>{
  if(sort==="value")return b.booking_value_minor-a.booking_value_minor||a.id-b.id;
  const aOK=a.contribution_margin!==null,bOK=b.contribution_margin!==null;if(aOK!==bOK)return aOK?-1:1;
  if(aOK&&bOK){const diff=sort==="highest"?b.contribution_margin-a.contribution_margin:a.contribution_margin-b.contribution_margin;if(diff)return diff;}
  return a.id-b.id;
 });
 const pageSize=25,pages=Math.max(1,Math.ceil(rows.length/pageSize));page=Math.min(Math.max(0,page),pages-1);
 table("bookings",[["Booking"],["Destination"],["Employee"],["Date"],["Booking value",true],["Net sales",true],["Supplier cost",true],["Direct expenses",true],["Recorded refunds",true],["Gross profit",true],["Contribution",true],["Margin",true],["Costing status"]],
 rows.slice(page*pageSize,(page+1)*pageSize).map(r=>[cell(r.booking_code),cell(r.destination),cell(r.employee),cell(dateLabel(report.filters.basis==="confirmed"?r.confirmed_day:r.completed_day)),cell(money(r.booking_value_minor),true),cell(money(r.net_sales_minor),true),cell(money(r.recorded_supplier_cost_minor),true),cell(money(r.direct_expenses_minor),true),cell(money(r.recorded_refunds_minor),true),cell(money(r.gross_profit_minor),true,r.gross_profit_minor<0?"negative":""),cell(money(r.contribution_minor),true,r.contribution_minor<0?"negative":""),cell(pct(r.contribution_margin),true,r.contribution_margin<0?"negative":""),cell(r.eligible?"Reviewed estimate":report.details.reason_labels[r.reason]||"Needs review",false,"status-text"+(r.eligible?"":" pending"))]));
 $("page").textContent=rows.length?num(page*pageSize+1)+"–"+num(Math.min(rows.length,(page+1)*pageSize))+" of "+num(rows.length):"0 bookings";
 $("prev").disabled=page===0;$("next").disabled=page>=pages-1;
}
function validated(d,requested){
 if(!d?.success||d.filters?.from!==requested.from||d.filters?.to!==requested.to||d.filters?.basis!==requested.basis||!d.confirmed||!d.completed||!d.details||!Number.isFinite(Date.parse(d.generated_at)))throw Error("Unexpected profitability response. Please refresh.");
 for(const s of [d.confirmed,d.completed]){for(const k of ["count","reviewed_count","excluded_count","booking_value_minor","excluded_booking_value_minor","recorded_refunds_minor","reviewed_net_sales_minor","reviewed_supplier_cost_minor","reviewed_direct_expenses_minor","reviewed_gross_profit_minor","reviewed_contribution_minor"])if(!Number.isSafeInteger(s[k]))throw Error("Incomplete profitability totals.");if(!s.reasons||s.reviewed_count+s.excluded_count!==s.count)throw Error("Incomplete costing coverage.");}
 for(const k of ["general_expenses_minor","undated_confirmed","undated_completed"])if(!Number.isSafeInteger(d[k])||d[k]<0)throw Error("Incomplete profit totals.");
 if(d.estimated_operating_result_minor!==null&&!Number.isSafeInteger(d.estimated_operating_result_minor))throw Error("Incomplete operating result.");
 for(const k of ["bookings","by_destination","by_employee","monthly","general_expense_categories"])if(!Array.isArray(d.details[k]))throw Error("Incomplete profitability breakdown.");
 if(!d.details.reason_labels||typeof d.details.reason_labels!=="object")throw Error("Incomplete costing reasons.");
 return d;
}
function render(d){
 const s=d.confirmed,c=d.completed;
 $("range").textContent=dateLabel(d.filters.from)+" – "+dateLabel(d.filters.to)+" (IST) · Current records as at "+new Date(d.generated_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})+" IST · ¹ Reviewed bookings only";
 $("confirmedCoverage").textContent=num(s.reviewed_count)+" of "+num(s.count)+" reviewed";
 $("completedCoverage").textContent=num(c.reviewed_count)+" of "+num(c.count)+" reviewed";
 summary("confirmedMetrics",s,false,d);summary("completedMetrics",c,true,d);
 issues("confirmedIssues",s,d.undated_confirmed,d.details.reason_labels,false);issues("completedIssues",c,d.undated_completed,d.details.reason_labels,true);
 renderTrend(d.details.monthly);
 table("expenses",[["Category"],["Recorded expenses",true],["Amount",true]],d.details.general_expense_categories.map(r=>[cell(r.category),cell(num(r.count),true),cell(money(r.amount_minor),true)]),"No general business expenses recorded in this period.");
 $("basisLabel").textContent=d.filters.basis==="confirmed"?"Confirmed by booking date":"Completed by return date";
 groupTable("destinations",d.details.by_destination,"Destination");groupTable("employees",d.details.by_employee,"Employee");
 report=d;page=0;bookingTable();$("workspace").hidden=false;
}
async function load(){
 const token=sessionStorage.getItem(KEY);const requestId=++sequence;controller?.abort();controller=null;clear();
 if(!token){controls(false);notice("Session missing. Sign in through Admin dashboard.",true);return;}
 const requested={from:$("from").value,to:$("to").value,basis:$("basis").value};
 controller=new AbortController();controls(false);notice("Loading live profitability…");
 try{const r=await fetch(API+"?"+new URLSearchParams(requested),{method:"GET",headers:{Authorization:"Bearer "+token},cache:"no-store",signal:controller.signal});if(requestId!==sequence)return;
  if(r.status===401||r.status===403){notice("Admin session expired or access denied. Sign in again.",true);return;}
  if(r.status===404)throw Error("Profitability API has not been deployed yet. Please retry after deployment.");
  const d=await r.json();if(!r.ok)throw Error(d.message||"Unable to load profitability.");
  if(requestId!==sequence||sessionStorage.getItem(KEY)!==token)return;render(validated(d,requested));notice();
 }catch(e){if(requestId===sequence){clear();notice(e.message||"Unable to load profitability.",true);}}
 finally{if(requestId===sequence){controller=null;controls(!!sessionStorage.getItem(KEY));}}
}
$("preset").addEventListener("change",()=>{preset($("preset").value);markEdited();});
for(const id of ["from","to"]){$(id).addEventListener("change",()=>{$("preset").value="custom";markEdited();});}
$("basis").addEventListener("change",markEdited);
$("filters").addEventListener("submit",e=>{e.preventDefault();load();});
for(const id of ["search","status","sort"])$(id).addEventListener(id==="search"?"input":"change",()=>{page=0;bookingTable();});
$("prev").addEventListener("click",()=>{page--;bookingTable();});$("next").addEventListener("click",()=>{page++;bookingTable();});
window.addEventListener("pageshow",e=>{if(e.persisted)load()});
$("from").max=$("to").max=dayNow();preset("month");
const linked=new URLSearchParams(location.search),linkedFrom=linked.get("from"),linkedTo=linked.get("to");
const dateOK=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
if(dateOK(linkedFrom)&&dateOK(linkedTo)&&linkedFrom<=linkedTo&&linkedTo<=dayNow()&&Date.parse(linkedTo)-Date.parse(linkedFrom)<=365*86400000){$("preset").value="custom";$("from").value=linkedFrom;$("to").value=linkedTo;}
load();

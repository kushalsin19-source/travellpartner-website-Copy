import {staffAccess} from "../employee/staff-access.js";
const staff=await staffAccess(["reports.financial_company"]);
"use strict";
const $=id=>document.getElementById(id);
const api="https://travellpartner-phase2b-api-staging.kushalsin19.workers.dev/api/"+staff.role+"/crm/reports";
const tokenKey=staff.tokenKey;
const dateNow=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
const addDays=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
const num=n=>Number(n??0).toLocaleString("en-IN");
const money=n=>n===null||n===undefined?"—":new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:2,maximumFractionDigits:2}).format(n/100);
const pct=n=>n===null||n===undefined?"—":n.toLocaleString("en-IN",{maximumFractionDigits:2})+"%";
const human=s=>String(s||"Not specified").replace(/_/g," ").replace(/^./,c=>c.toUpperCase());
const dateLabel=d=>d?new Date(d+"T00:00:00Z").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}):"—";
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e;};
const field=(key,label,type="num",note="")=>({key,label,type,note});
const tabs=[["overviewTab","overview"],["salesTab","sales"],["employeeTab","employees"],["destinationTab","destinations"],["financeTab","finance"],["opsTab","ops"]];
const salesFields=[
 field("new_leads","New leads"),field("cohort_quoted","New leads with quotation"),field("cohort_booked","New leads converted"),field("cohort_conversion","Cohort conversion","pct"),field("cohort_lost","New leads lost"),field("open_leads","Current open leads"),
 field("quoted_leads","Leads quoted in period"),field("quotations","Quotations created / revised"),field("quote_versions","Quotation versions"),field("bookings","Bookings confirmed"),field("booking_value_minor","Confirmed booking value","money")
];
const financeFields=[
 field("receipts_period_minor","Verified receipts in period","money"),field("supplier_paid_period_minor","Supplier payments in period","money"),
 field("confirmed_count","Current confirmed bookings"),field("unconfirmed_count","Current unconfirmed accepted cases"),field("confirmed_total_minor","Confirmed booking value (current)","money"),
 field("received_confirmed_minor","Verified collections (confirmed)","money"),field("customer_outstanding_minor","Original customer balance (before refunds)","money"),
 field("unconfirmed_received_minor","Verified collections (unconfirmed)","money"),field("pending_verification_minor","Payments pending verification","money"),
 field("supplier_cost_minor","Committed supplier cost","money"),field("supplier_paid_minor","Recorded supplier payments","money"),field("supplier_outstanding_minor","Supplier outstanding","money"),field("supplier_unscheduled_minor","Unscheduled cost","money"),field("supplier_overdue_minor","Overdue supplier payments","money"),field("supplier_due_minor","Due today–7 days","money"),
 field("missing_cost_count","Bookings without costs"),field("draft_cost_count","Bookings with draft costs"),field("unknown_tax_count","Bookings with unknown tax"),field("reviewed_count","Bookings with reviewed estimate"),field("reviewed_net_sales_minor","Reviewed net sales","money"),field("reviewed_contribution_minor","Reviewed estimated contribution","money"),field("refunded_review_count","Refunded bookings excluded from estimate")
];
const extrasFields=[field("refunds_period_minor","Customer refunds in period","money"),field("expenses_period_minor","Non-supplier expenses in period","money"),field("unallocated_expenses_period_minor","Included general expenses","money"),field("refunds_current_minor","Current recorded refunds","money"),field("retained_current_minor","Current net retained customer cash","money")];
const netCash=f=>f.receipts_period_minor-f.supplier_paid_period_minor-f.refunds_period_minor-f.expenses_period_minor;
const opsFields=[
 field("confirmed_trips","Confirmed trips"),field("departing_7","Departing today–7 days"),field("departing_30","Departing today–30 days"),field("pretrip_pending","Pre-trip checklist pending"),field("travelling","Travelling"),field("completed","Completed"),field("undated","Missing departure date"),field("not_started","Not started"),field("preparing","Preparing"),field("ready","Checklist complete")
];
const taskFields=[field("pending_hotels","Hotel confirmations"),field("pending_transport","Transport / DMC confirmations"),field("pending_driver","Driver / vehicle details"),field("pending_vouchers","Vouchers"),field("pending_briefing","Customer briefing"),field("pending_feedback","Completed trips: feedback")];
const dailyFields=[field("day","Date","date"),field("leads","New leads"),field("quote_versions","Quotation versions"),field("bookings","Bookings confirmed"),field("booking_value_minor","Booking value","money"),field("receipts_minor","Verified receipts","money"),field("supplier_paid_minor","Supplier payments","money"),field("refunds_minor","Customer refunds","money"),field("expenses_minor","Non-supplier expenses","money")];
const upcomingFields=[field("booking_code","Booking reference","text"),field("destination","Destination","text"),field("employee_name","Assigned employee","text"),field("departure","Departure","date"),field("return_date","Return","date"),field("stage","Operations stage","human"),field("pre_done","Pre-trip tasks complete (of 5)"),field("case_id","Open checklist","link")];
let report=null,loading=false,dirty=false,activeTab="overview",controller=null;
function notice(text="",error=false){const m=$("message");m.textContent=text;m.hidden=!text;m.className=error?"notice error":"notice";}
function clear(){report=null;$("workspace").hidden=true;$("export").disabled=true;for(const id of ["topMetrics","funnel","queue","trendBars","trendTable","salesMetrics","sourceTable","statusTable","employeeTable","destinationTable","employeeFinance","destinationFinance","flowMetrics","customerMetrics","supplierMetrics","marginMetrics","opsMetrics","taskBars","stageBars","upcomingTable"])$(id).replaceChildren();}
function controlsEnabled(enabled){for(const id of ["preset","from","to","employee","destination","apply","reset"])$(id).disabled=!enabled;}
function setTab(id){activeTab=id;for(const [button,panel] of tabs){$(button).setAttribute("aria-selected",String(id===panel));$(panel).hidden=id!==panel;}}
function preset(name){
 const today=dateNow(),start=today.slice(0,7)+"-01";let from=start,to=today;
 if(name==="previous"){to=addDays(start,-1);from=to.slice(0,7)+"-01";}else if(name==="30"||name==="90")from=addDays(today,1-Number(name));else if(name==="custom")return;
 $("from").value=from;$("to").value=to;
}
function changed(){dirty=true;$("export").disabled=true;$("applied").textContent=report?"Filters changed. Apply to update reports.":"";}
function options(select,items,first,selected){
 const blank=node("option",first);blank.value="";select.replaceChildren(blank);
 for(const [id,label] of items){const o=node("option",label);o.value=String(id);select.append(o);}
 if(selected&&!items.some(([id])=>String(id)===selected)){const o=node("option",selected);o.value=selected;select.append(o);}
 select.value=selected;
}
function value(row,f){
 const v=(f.key==="reviewed_net_sales_minor"||f.key==="reviewed_contribution_minor")&&row.reviewed_count===0?null:row[f.key];if(f.type==="money")return money(v);if(f.type==="pct")return pct(v);if(f.type==="date")return dateLabel(v);if(f.type==="human")return human(v);if(f.type==="text")return v??"—";return v===null||v===undefined?"—":num(v);
}
function metrics(id,rows){
 const parent=$(id);parent.replaceChildren();for(const [label,val,note] of rows){const card=node("div",undefined,"metric");card.append(node("span",label),node("strong",val));if(note)card.append(node("span",note,"note"));parent.append(card);}
}
const metricRows=(r,fields)=>fields.map(f=>[f.label,value(r,f),f.note]);
function table(id,fields,rows,empty="No records match these filters."){
 const target=$(id),wrap=node("div",undefined,"table-wrap"),t=node("table"),thead=node("thead"),head=node("tr"),body=node("tbody");
 for(const f of fields){const th=node("th",f.label,["num","pct","money"].includes(f.type)?"num":"");th.scope="col";head.append(th);}
 thead.append(head);t.append(thead);
 if(!rows.length){const tr=node("tr"),td=node("td",empty,"empty");td.colSpan=fields.length;tr.append(td);body.append(tr);}
 else for(const r of rows){const tr=node("tr");for(const f of fields){const td=node("td",undefined,["num","pct","money"].includes(f.type)?"num":"");
 if(f.type==="link"){const a=node("a","Open");a.href="operations.html?case="+encodeURIComponent(r.case_id);td.append(a);}else td.textContent=value(r,f);tr.append(td);}body.append(tr);}
 t.append(body);wrap.append(t);target.replaceChildren(wrap);
}
function bars(id,pairs){
 const p=$(id);p.replaceChildren();const max=Math.max(1,...pairs.map(x=>x[1]));
 for(const [label,n] of pairs){const line=node("div",undefined,"bar-line"),track=node("div",undefined,"bar-track"),fill=node("div",undefined,"bar-fill");fill.style.width=Math.max(0,n/max*100)+"%";track.append(fill);line.append(node("span",label),track,node("strong",num(n)));p.append(line);}
 if(!pairs.length)p.append(node("p","No activity in this period.","muted"));
}
function periodRows(d){
 const rows=new Map(); // weekly buckets for long reports; monthly for a quarter or longer.
 const length=(Date.parse(d.filters.to)-Date.parse(d.filters.from))/86400000+1;
 for(const r of d.trend){
  const key=length>92?r.day.slice(0,7):length>14?addDays(d.filters.from,Math.floor((Date.parse(r.day)-Date.parse(d.filters.from))/86400000/7)*7):r.day;
  if(!rows.has(key))rows.set(key,{leads:0,bookings:0});
  rows.get(key).leads+=r.leads;rows.get(key).bookings+=r.bookings;
 }
 return [...rows.entries()].slice(-15);
}
function render(d){
 const s=d.sales.summary,f=d.finance.summary,o=d.operations,fl=d.followups;
 const employee=d.filters.employee===null?"All employees":d.filters.employee===0?"Unassigned":d.options.employees.find(e=>e.id===d.filters.employee)?.name||"Employee #"+d.filters.employee;
 $("scopeCaption").textContent=dateLabel(d.filters.from)+" – "+dateLabel(d.filters.to)+" · "+employee+" · "+(d.filters.destination||"All destinations")+" · Current position as at "+dateLabel(d.today);
 metrics("topMetrics",[
  ["New leads",num(s.new_leads),"Created in period"],["Bookings confirmed",num(s.bookings),"Confirmed in period"],["Confirmed booking value",money(s.booking_value_minor),"Includes recorded taxes"],["Verified customer receipts",money(f.receipts_period_minor),"Payment dates in period"],["Cohort conversion",pct(s.cohort_conversion),"New leads converted to date"]
 ]);
 bars("funnel",[["New leads",s.new_leads],["With quotations",s.cohort_quoted],["Confirmed live",s.cohort_booked]]);
 $("conversion").textContent=s.new_leads?"Cohort conversion: "+pct(s.cohort_conversion)+" · "+num(s.cohort_booked)+" of "+num(s.new_leads)+" leads.":"No new leads in this period.";
 bars("queue",[["Open leads",s.open_leads],["Pending follow-ups",fl.pending],["Overdue follow-ups",fl.overdue],["Follow-ups due today",fl.due_today],["Departures in 7 days",o.departing_7],["Pre-trip pending",o.pretrip_pending]]);
 const trend=periodRows(d);
 bars("trendBars",trend.map(([k,v])=>[k+" · Leads",v.leads]).flatMap((x,i)=>[x,[trend[i][0]+" · Bookings",trend[i][1].bookings]]));
 table("trendTable",dailyFields,d.trend,"No lead, booking or payment activity in this period.");
 metrics("salesMetrics",metricRows(s,salesFields));
 const dimField=label=>field("label",label,"text");
 const sorted=rows=>[...rows].sort((a,b)=>b.new_leads-a.new_leads||b.bookings-a.bookings||a.label.localeCompare(b.label));
 table("sourceTable",[dimField("Source"),...salesFields],sorted(d.sales.by_source));
 table("statusTable",[field("status","Lead status","human"),field("leads","New leads")],d.sales.statuses);
 table("employeeTable",[dimField("Employee"),...salesFields],sorted(d.sales.by_employee));
 table("destinationTable",[dimField("Destination"),...salesFields],sorted(d.sales.by_destination));
 table("employeeFinance",[dimField("Employee"),...financeFields],d.finance.by_employee);
 table("destinationFinance",[dimField("Destination"),...financeFields],d.finance.by_destination);
 metrics("flowMetrics",metricRows(f,financeFields.slice(0,2).concat(extrasFields.slice(0,3))).concat([["Net recorded cash movement",money(netCash(f)),"Receipts less supplier payments, refunds and expenses; not profit"]]));
 metrics("customerMetrics",metricRows(f,financeFields.slice(2,9).concat(extrasFields.slice(3))));
 metrics("supplierMetrics",metricRows(f,financeFields.slice(9,15)));
 const margin=f.reviewed_count&&f.reviewed_net_sales_minor>0?Math.round(f.reviewed_contribution_minor/f.reviewed_net_sales_minor*10000)/100:null;
 metrics("marginMetrics",[
  ["Reviewed estimates",num(f.reviewed_count),num(f.confirmed_count)+" confirmed bookings in scope"],["Reviewed net sales",f.reviewed_count?money(f.reviewed_net_sales_minor):"—"],["Reviewed estimated contribution",f.reviewed_count?money(f.reviewed_contribution_minor):"—"],["Reviewed estimated margin",pct(margin)]
 ]);
 $("marginNote").textContent=num(f.missing_cost_count)+" bookings without costs; "+num(f.draft_cost_count)+" with draft costs; "+num(f.unknown_tax_count)+" with unknown or inconsistent recorded tax; "+num(f.refunded_review_count)+" refunded bookings omitted from contribution. These quality categories may overlap.";
 metrics("opsMetrics",metricRows(o,opsFields.slice(0,7)));
 bars("taskBars",taskFields.map(x=>[x.label,o[x.key]]));
 bars("stageBars",opsFields.slice(7).concat(opsFields.slice(4,6)).map(x=>[x.label,o[x.key]]));
 $("upcomingNote").textContent=o.upcoming_limited?"Showing first 100 of "+num(o.departing_30)+" upcoming departures. Narrow employee or destination to view more.":"All "+num(o.departing_30)+" upcoming departures matching current scope.";
 table("upcomingTable",upcomingFields,o.upcoming,"No upcoming confirmed live departures in the next 30 days.");
 setTab(activeTab);
}
function validateResponse(d){if(!d?.success||!d.filters||!d.options||!d.sales?.summary||!d.finance?.summary||!d.operations||!Array.isArray(d.trend)||!d.followups)throw Error("Unexpected report response. Please refresh.");}
async function load(){
 if(loading)return;const token=sessionStorage.getItem(tokenKey);if(!token){clear();$("controls").hidden=true;notice("Session expired or missing. Sign in through the Admin dashboard.",true);return;}
 const requested={from:$("from").value,to:$("to").value,employee:$("employee").value,destination:$("destination").value};
 loading=true;dirty=true;clear();controlsEnabled(false);notice("Loading live business reports…");$("applied").textContent="";
 controller=new AbortController();
 try{
  const response=await fetch(api+"?"+new URLSearchParams(requested),{method:"GET",headers:{Authorization:"Bearer "+token},cache:"no-store",signal:controller.signal});
  let d;try{d=await response.json()}catch{d={}}
  if(response.status===401||response.status===403){$("controls").hidden=true;throw Error(response.status===401?"Session expired or missing. Sign in through the Admin dashboard.":"Super Admin access required.");}
  if(!response.ok)throw Error(d.message||"Unable to load reports (HTTP "+response.status+").");
  validateResponse(d);render(d);
  options($("employee"),[[0,"Unassigned"],...d.options.employees.map(e=>[e.id,e.name+(e.active?"":" (inactive)")])],"All employees",requested.employee);
  options($("destination"),d.options.destinations.map(x=>[x,x]),"All destinations",requested.destination);
  report=d;dirty=false;$("controls").hidden=false;$("workspace").hidden=false;$("export").disabled=false;$("applied").textContent="Updated "+new Date(d.generated_at).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit"});notice();
 }catch(e){clear();notice(e.message||"Unable to load business reports.",true);}
 finally{loading=false;controller=null;controlsEnabled(true);}
}
function excelValue(r,f){
 const v=(f.key==="reviewed_net_sales_minor"||f.key==="reviewed_contribution_minor")&&r.reviewed_count===0?null:r[f.key];if(v===null||v===undefined)return null;if(f.type==="money")return v/100;if(f.type==="human")return human(v);return v;
}
function sheet(name,fields,rows){return {name,headers:fields.map(f=>f.label+(f.type==="money"?" (INR)":f.type==="pct"?" (%)":"")),rows:rows.map(r=>fields.map(f=>excelValue(r,f))),moneyCols:fields.map((f,i)=>f.type==="money"?i:-1).filter(i=>i>=0)};}
function workbook(d){
 const s=d.sales.summary,f=d.finance.summary,o=d.operations;
 const employee=d.filters.employee===null?"All employees":d.filters.employee===0?"Unassigned":d.options.employees.find(e=>e.id===d.filters.employee)?.name||"Employee #"+d.filters.employee;
 const info=[
  ["From (IST)",d.filters.from,""],["To (IST, inclusive)",d.filters.to,""],["Employee",employee,"Current assignment, not historical ownership."],["Destination",d.filters.destination||"All destinations","Current destination on lead."],["Generated at (UTC)",d.generated_at,"Current ledger state; not a historical month-end snapshot."],
  ...salesFields.map(x=>[x.label+(x.type==="money"?" (INR)":x.type==="pct"?" (%)":""),excelValue(s,x),x.key.startsWith("cohort_")?"Leads created in period, current outcome.":x.key==="open_leads"?"Current open leads, all dates.":"Period activity."]),
  ...financeFields.map(x=>[x.label+(x.type==="money"?" (INR)":""),x.key.startsWith("reviewed_")&&x.type==="money"&&!f.reviewed_count?null:excelValue(f,x),x.key.includes("period")?"Payment date in selected period.":"Current all-date balance or count."]),
  ...extrasFields.map(x=>[x.label+" (INR)",excelValue(f,x),x.key.includes("period")?"Payment/refund date in selected period; general expenses only without employee/destination filters.":"Current all-date ledger."]),
  ["Net recorded cash movement (INR)",netCash(f)/100,"Receipts less supplier payments, recorded refunds and non-supplier expenses; not profit."],
  ["Pending follow-ups",d.followups.pending,"Current"],["Overdue follow-ups",d.followups.overdue,"Current"],["Follow-ups due today",d.followups.due_today,"Current; may overlap overdue."],
  ["Exclusions","","Marked test cases and associated leads / quotations, and TP-TEST booking codes. Unmarked dummy leads without a case cannot be identified automatically."],
  ["Receipts","","Gross verified receipts, including verified advances on real accepted but unconfirmed bookings. Original contractual balance is before refunds, not a revised amount due. General expenses appear only without employee/destination filters. Employee/destination finance detail remains gross; filter the report for refund/expense amounts."],
  ["Contribution","","Only reviewed, confirmed supplier costs with matching recorded GST/TCS; excludes overheads, refunds and tax recoverability adjustments. Not accounting profit."],
  ["Quotations","","Distinct quote records with a version created in period; does not prove quotation delivery."],
  ["Dates","","Lead, quote and confirmation timestamps converted to IST; recorded payment dates are calendar dates. Current items not date restricted."],
  ["Upcoming departures","","First 100 within 30 days when more than 100; filter by employee/destination. All other counts use the full matching scope."]
 ];
 const dim=label=>field("label",label,"text");
 return [{name:"Summary",headers:["Metric / filter","Value","Definition"],rows:info,filter:false},
  sheet("Daily activity",dailyFields,d.trend),
  sheet("Employee sales",[field("id","Employee ID"),dim("Employee"),...salesFields],d.sales.by_employee),
  sheet("Destination sales",[dim("Destination"),...salesFields],d.sales.by_destination),
  sheet("Lead sources",[dim("Source"),...salesFields],d.sales.by_source),
  sheet("Lead status",[field("status","Lead status","human"),field("leads","New leads")],d.sales.statuses),
  sheet("Employee finance",[field("id","Employee ID"),dim("Employee"),...financeFields],d.finance.by_employee),
  sheet("Destination finance",[dim("Destination"),...financeFields],d.finance.by_destination),
  {name:"Operations",headers:["Metric","Count"],rows:[...opsFields,...taskFields].map(x=>[x.label,o[x.key]]).concat([["Pending follow-ups",d.followups.pending],["Overdue follow-ups",d.followups.overdue],["Follow-ups due today",d.followups.due_today]])},
  sheet("Upcoming departures",upcomingFields.filter(x=>x.type!=="link"),o.upcoming)];
}
for(const [button,panel] of tabs)$(button).onclick=()=>setTab(panel);
$("preset").addEventListener("change",()=>{preset($("preset").value);changed();});
for(const id of ["from","to"] )$(id).addEventListener("change",()=>{$("preset").value="custom";changed();});
for(const id of ["employee","destination"])$(id).addEventListener("change",changed);
$("filterForm").addEventListener("submit",e=>{e.preventDefault();load();});
$("reset").onclick=()=>{$("preset").value="month";preset("month");$("employee").value="";$("destination").value="";load();};
$("export").onclick=()=>{if(!report||dirty||loading)return;try{window.MISExcel.download(workbook(report),"Travellpartner_MIS_"+report.filters.from+"_to_"+report.filters.to+".xlsx");}catch(e){notice("Excel export failed: "+e.message,true);}};
$("preset").value="month";preset("month");$("from").max=dateNow();$("to").max=dateNow();
if(sessionStorage.getItem(tokenKey))$("controls").hidden=false;
load();

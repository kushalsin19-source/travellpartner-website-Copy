import {granted} from "./employee-permissions.js";
// Read-only business MIS. All event dates use India calendar days; snapshots use current records.
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const fail=(message,status=400)=>reply({success:false,message},status);
const dateOK=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const dayPlus=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
const localDay=timestamp=>"date("+timestamp+", '+05:30')";
const period=d=>d+" BETWEEN (SELECT start_day FROM params) AND (SELECT end_day FROM params)";
const dest="COALESCE(NULLIF(TRIM(l.destination),''),'(Not specified)')";
const notTest="NOT EXISTS (SELECT 1 FROM crm_booking_cases t WHERE t.lead_id=l.id AND (t.is_test=1 OR t.booking_code LIKE 'TP-TEST-%'))";
const scope=`WITH params(start_day,end_day,employee,destination,today,soon,next30,now_utc) AS (VALUES(?,?,?,?,?,?,?,?)),
scoped AS (
 SELECT l.id,l.status,COALESCE(NULLIF(TRIM(l.source),''),'(Not specified)') AS source,
 COALESCE(l.assigned_employee_id,0) AS employee_id,
 CASE WHEN l.assigned_employee_id IS NULL THEN 'Unassigned' ELSE COALESCE(e.name,'Employee #'||l.assigned_employee_id) END AS employee_name,
 ${dest} AS destination, l.created_at,l.travel_date
 FROM crm_leads l LEFT JOIN employee_accounts e ON e.id=l.assigned_employee_id CROSS JOIN params p
 WHERE ${notTest} AND (p.employee IS NULL OR COALESCE(l.assigned_employee_id,0)=p.employee)
 AND (p.destination='' OR ${dest}=p.destination COLLATE NOCASE)
),
cases AS (
 SELECT c.id AS case_id,c.lead_id,c.booking_code,c.confirmed_at,c.total_minor,c.quotation_version_id,
 CASE WHEN c.booking_code IS NOT NULL AND c.confirmed_at IS NOT NULL THEN 1 ELSE 0 END AS confirmed,
 l.employee_id,l.employee_name,l.destination,l.source,l.travel_date
 FROM crm_booking_cases c JOIN scoped l ON l.id=c.lead_id
 WHERE c.is_test=0 AND (c.booking_code IS NULL OR c.booking_code NOT LIKE 'TP-TEST-%')
)`;
const dims="employee_id,employee_name,destination COLLATE NOCASE,source COLLATE NOCASE";
const dimSelect="employee_id,employee_name,MIN(destination) AS destination,MIN(source) AS source";
const qSales=scope+`,
quotes AS (
 SELECT q.lead_id,COUNT(v.id) AS versions,
 SUM(CASE WHEN ${period(localDay("v.created_at"))} THEN 1 ELSE 0 END) AS period_versions,
 COUNT(DISTINCT CASE WHEN ${period(localDay("v.created_at"))} THEN q.id END) AS period_quotes
 FROM crm_quotations q JOIN scoped l ON l.id=q.lead_id JOIN crm_quotation_versions v ON v.quotation_id=q.id GROUP BY q.lead_id
),
sales AS (
 SELECT l.*,COALESCE(q.versions,0) AS versions,COALESCE(q.period_versions,0) AS period_versions,COALESCE(q.period_quotes,0) AS period_quotes,
 COALESCE(c.confirmed,0) AS confirmed,c.confirmed_at,c.total_minor,
 CASE WHEN ${period(localDay("l.created_at"))} THEN 1 ELSE 0 END AS new_lead,
 CASE WHEN c.confirmed=1 AND ${period(localDay("c.confirmed_at"))} THEN 1 ELSE 0 END AS period_booking
 FROM scoped l LEFT JOIN quotes q ON q.lead_id=l.id LEFT JOIN cases c ON c.lead_id=l.id
)
SELECT ${dimSelect},SUM(new_lead) AS new_leads,
 SUM(CASE WHEN new_lead=1 AND versions>0 THEN 1 ELSE 0 END) AS cohort_quoted,
 SUM(CASE WHEN new_lead=1 AND confirmed=1 THEN 1 ELSE 0 END) AS cohort_booked,
 SUM(CASE WHEN new_lead=1 AND status='lost' THEN 1 ELSE 0 END) AS cohort_lost,
 SUM(CASE WHEN status NOT IN ('lost','closed','confirmed') AND confirmed=0 THEN 1 ELSE 0 END) AS open_leads,
 SUM(period_quotes) AS quotations,SUM(period_versions) AS quote_versions,
 SUM(CASE WHEN period_versions>0 THEN 1 ELSE 0 END) AS quoted_leads,
 SUM(period_booking) AS bookings,SUM(CASE WHEN period_booking=1 THEN total_minor ELSE 0 END) AS booking_value_minor
FROM sales GROUP BY ${dims} LIMIT 2001`;
const qStatus=scope+` SELECT status,COUNT(*) AS leads FROM scoped WHERE ${period(localDay("created_at"))} GROUP BY status ORDER BY leads DESC`;
const qFinance=scope+`,
customer AS (
 SELECT p.case_id,
 SUM(CASE WHEN p.status='verified' THEN p.amount_minor ELSE 0 END) AS received,
 SUM(CASE WHEN p.status='pending' THEN p.amount_minor ELSE 0 END) AS pending,
 SUM(CASE WHEN p.status='verified' AND ${period("p.paid_on")} THEN p.amount_minor ELSE 0 END) AS received_period
 FROM crm_booking_payments p JOIN cases c ON c.case_id=p.case_id GROUP BY p.case_id
),
services AS (
 SELECT s.id,s.case_id,s.cost_minor,s.status FROM crm_supplier_services s JOIN cases c ON c.case_id=s.case_id WHERE c.confirmed=1 AND s.status!='voided'
),
costs AS (SELECT case_id,SUM(cost_minor) AS cost,COUNT(*) AS service_count,SUM(status='planned') AS planned FROM services GROUP BY case_id),
installments AS (
 SELECT i.id,s.case_id,i.amount_minor,i.due_date,
 COALESCE(SUM(p.amount_minor),0) AS paid,
 COALESCE(SUM(CASE WHEN ${period("p.paid_on")} THEN p.amount_minor ELSE 0 END),0) AS paid_period
 FROM crm_supplier_installments i JOIN services s ON s.id=i.service_id LEFT JOIN crm_supplier_payments p ON p.installment_id=i.id AND p.voided_at IS NULL
 WHERE i.voided_at IS NULL GROUP BY i.id,s.case_id,i.amount_minor,i.due_date
),
supplier AS (
 SELECT case_id,SUM(amount_minor) AS scheduled,SUM(paid) AS paid,SUM(paid_period) AS paid_period,
 SUM(CASE WHEN due_date<(SELECT today FROM params) THEN MAX(0,amount_minor-paid) ELSE 0 END) AS overdue,
 SUM(CASE WHEN due_date BETWEEN (SELECT today FROM params) AND (SELECT soon FROM params) THEN MAX(0,amount_minor-paid) ELSE 0 END) AS due
 FROM installments GROUP BY case_id
),
ledger AS (
 SELECT c.*,COALESCE(u.received,0) AS received,COALESCE(u.pending,0) AS pending,COALESCE(u.received_period,0) AS received_period,
 COALESCE(k.cost,0) AS cost,COALESCE(k.service_count,0) AS service_count,COALESCE(k.planned,0) AS planned,
 COALESCE(s.scheduled,0) AS scheduled,COALESCE(s.paid,0) AS paid,COALESCE(s.paid_period,0) AS paid_period,
 COALESCE(s.overdue,0) AS overdue,COALESCE(s.due,0) AS due,COALESCE(r.reviewed,0) AS reviewed,
 COALESCE((SELECT SUM(rf.amount_minor) FROM crm_finance_refunds rf WHERE rf.case_id=c.case_id AND rf.voided_at IS NULL),0) AS refund_total,
 CASE WHEN json_valid(v.package_snapshot) THEN CASE WHEN json_type(v.package_snapshot,'$.pricing.gst_minor')='integer' THEN json_extract(v.package_snapshot,'$.pricing.gst_minor') END END AS gst,
 CASE WHEN json_valid(v.package_snapshot) THEN CASE WHEN json_type(v.package_snapshot,'$.pricing.tcs_minor')='integer' THEN json_extract(v.package_snapshot,'$.pricing.tcs_minor') END END AS tcs,
 CASE WHEN json_valid(v.package_snapshot) THEN CASE WHEN json_type(v.package_snapshot,'$.pricing.subtotal_minor')='integer' THEN json_extract(v.package_snapshot,'$.pricing.subtotal_minor') END END AS subtotal
 FROM cases c LEFT JOIN customer u ON u.case_id=c.case_id LEFT JOIN costs k ON k.case_id=c.case_id LEFT JOIN supplier s ON s.case_id=c.case_id
 LEFT JOIN crm_supplier_costing_reviews r ON r.case_id=c.case_id LEFT JOIN crm_quotation_versions v ON v.id=c.quotation_version_id
),
quality AS (
 SELECT *,CASE WHEN typeof(gst)='integer' AND typeof(tcs)='integer' AND typeof(subtotal)='integer'
 AND gst>=0 AND tcs>=0 AND subtotal>=gst AND subtotal+tcs=total_minor THEN 1 ELSE 0 END AS valid_tax
 FROM ledger
)
SELECT ${dimSelect},SUM(received_period) AS receipts_period_minor,SUM(paid_period) AS supplier_paid_period_minor,
 SUM(confirmed) AS confirmed_count,SUM(1-confirmed) AS unconfirmed_count,
 SUM(CASE WHEN confirmed=1 THEN total_minor ELSE 0 END) AS confirmed_total_minor,
 SUM(CASE WHEN confirmed=1 THEN received ELSE 0 END) AS received_confirmed_minor,
 SUM(CASE WHEN confirmed=1 THEN MAX(0,total_minor-received) ELSE 0 END) AS customer_outstanding_minor,
 SUM(CASE WHEN confirmed=0 THEN received ELSE 0 END) AS unconfirmed_received_minor,
 SUM(pending) AS pending_verification_minor,SUM(cost) AS supplier_cost_minor,SUM(paid) AS supplier_paid_minor,
 SUM(MAX(0,cost-paid)) AS supplier_outstanding_minor,SUM(MAX(0,cost-scheduled)) AS supplier_unscheduled_minor,
 SUM(overdue) AS supplier_overdue_minor,SUM(due) AS supplier_due_minor,
 SUM(CASE WHEN confirmed=1 AND service_count=0 THEN 1 ELSE 0 END) AS missing_cost_count,
 SUM(CASE WHEN confirmed=1 AND service_count>0 AND (reviewed=0 OR planned>0) THEN 1 ELSE 0 END) AS draft_cost_count,
 SUM(CASE WHEN confirmed=1 AND valid_tax=0 THEN 1 ELSE 0 END) AS unknown_tax_count,
 SUM(CASE WHEN confirmed=1 AND refund_total=0 AND service_count>0 AND planned=0 AND reviewed=1 AND valid_tax=1 THEN 1 ELSE 0 END) AS reviewed_count,
 SUM(CASE WHEN confirmed=1 AND refund_total=0 AND service_count>0 AND planned=0 AND reviewed=1 AND valid_tax=1 THEN total_minor-gst-tcs ELSE 0 END) AS reviewed_net_sales_minor,
 SUM(CASE WHEN confirmed=1 AND refund_total=0 AND service_count>0 AND planned=0 AND reviewed=1 AND valid_tax=1 THEN total_minor-gst-tcs-cost ELSE 0 END) AS reviewed_contribution_minor,
 SUM(CASE WHEN confirmed=1 AND refund_total>0 THEN 1 ELSE 0 END) AS refunded_review_count
FROM quality GROUP BY ${dims} LIMIT 2001`;
const expenseScope="((x.case_id IS NULL AND (SELECT employee FROM params) IS NULL AND (SELECT destination FROM params)='') OR c.confirmed=1)";
const qExtras=scope+`,refunds AS (
 SELECT COALESCE(SUM(r.amount_minor),0) AS refunds_current_minor,COALESCE(SUM(CASE WHEN ${period("r.refunded_on")} THEN r.amount_minor ELSE 0 END),0) AS refunds_period_minor
 FROM crm_finance_refunds r JOIN cases c ON c.case_id=r.case_id WHERE r.voided_at IS NULL
),expense_totals AS (
 SELECT COALESCE(SUM(x.amount_minor),0) AS expenses_period_minor,COALESCE(SUM(CASE WHEN x.case_id IS NULL THEN x.amount_minor ELSE 0 END),0) AS unallocated_expenses_period_minor
 FROM crm_finance_expenses x LEFT JOIN cases c ON c.case_id=x.case_id WHERE x.voided_at IS NULL AND ${expenseScope} AND ${period("x.paid_on")}
)
SELECT refunds.*,expense_totals.* FROM refunds CROSS JOIN expense_totals`;
// D1 permits at most five SELECT terms per compound statement. Keep the
// original five operational streams separate from the two finance streams.
const qTrend=scope+`,events AS (
 SELECT ${localDay("created_at")} AS day,1 AS leads,0 AS quote_versions,0 AS bookings,0 AS booking_value_minor,0 AS receipts_minor,0 AS supplier_paid_minor FROM scoped
 UNION ALL SELECT ${localDay("v.created_at")},0,1,0,0,0,0 FROM crm_quotation_versions v JOIN crm_quotations q ON q.id=v.quotation_id JOIN scoped l ON l.id=q.lead_id
 UNION ALL SELECT ${localDay("confirmed_at")},0,0,1,total_minor,0,0 FROM cases WHERE confirmed=1
 UNION ALL SELECT p.paid_on,0,0,0,0,p.amount_minor,0 FROM crm_booking_payments p JOIN cases c ON c.case_id=p.case_id WHERE p.status='verified'
 UNION ALL SELECT p.paid_on,0,0,0,0,0,p.amount_minor FROM crm_supplier_payments p JOIN crm_supplier_installments i ON i.id=p.installment_id JOIN crm_supplier_services s ON s.id=i.service_id JOIN cases c ON c.case_id=s.case_id WHERE c.confirmed=1 AND s.status!='voided' AND i.voided_at IS NULL AND p.voided_at IS NULL
)
SELECT day,SUM(leads) AS leads,SUM(quote_versions) AS quote_versions,SUM(bookings) AS bookings,SUM(booking_value_minor) AS booking_value_minor,SUM(receipts_minor) AS receipts_minor,SUM(supplier_paid_minor) AS supplier_paid_minor FROM events WHERE ${period("day")} GROUP BY day ORDER BY day`;
const qFinanceTrend=scope+`,finance_events AS (
 SELECT r.refunded_on AS day,r.amount_minor AS refunds_minor,0 AS expenses_minor FROM crm_finance_refunds r JOIN cases c ON c.case_id=r.case_id WHERE r.voided_at IS NULL
 UNION ALL SELECT x.paid_on,0,x.amount_minor FROM crm_finance_expenses x LEFT JOIN cases c ON c.case_id=x.case_id WHERE x.voided_at IS NULL AND ${expenseScope}
)
SELECT day,SUM(refunds_minor) AS refunds_minor,SUM(expenses_minor) AS expenses_minor FROM finance_events WHERE ${period("day")} GROUP BY day ORDER BY day`;
const dailyKeys=["leads","quote_versions","bookings","booking_value_minor","receipts_minor","supplier_paid_minor","refunds_minor","expenses_minor"];
function mergeTrend(activity,finance){
 const byDay=new Map();
 for(const rows of [activity,finance])for(const row of rows){
  if(!byDay.has(row.day))byDay.set(row.day,{day:row.day,...Object.fromEntries(dailyKeys.map(key=>[key,0]))});
  const merged=byDay.get(row.day);
  for(const key of dailyKeys){
   if(!Object.hasOwn(row,key))continue;
   const n=merged[key]+row[key];
   if(!Number.isSafeInteger(row[key])||!Number.isSafeInteger(n))throw Error("Unsafe daily numeric total");
   merged[key]=n;
  }
 }
 return [...byDay.values()].sort((a,b)=>a.day.localeCompare(b.day));
}
const tasks=["hotels","transport","driver","vouchers","briefing"];
const status=k=>`COALESCE(json_extract(tasks,'$.${k}.status'),'pending')`;
const resolved=k=>status(k)+" IN ('done','not_applicable')";
const preDone=tasks.map(k=>"("+resolved(k)+")").join("+");
const opCTE=scope+`,
ops AS (
 SELECT c.case_id,c.booking_code,c.destination,c.employee_id,c.employee_name,
 CASE WHEN o.case_id IS NOT NULL THEN o.start_date WHEN date(c.travel_date,'+0 days')=c.travel_date THEN c.travel_date ELSE '' END AS departure,
 COALESCE(o.end_date,'') AS return_date,CASE WHEN json_valid(o.tasks_json) THEN o.tasks_json ELSE '{}' END AS tasks
 FROM cases c LEFT JOIN crm_booking_operations o ON o.case_id=c.case_id WHERE c.confirmed=1
),
stages AS (
 SELECT *,${preDone} AS pre_done,CASE WHEN ${status("completion")}='done' THEN 'completed' WHEN ${status("departure")}='done' THEN 'travelling'
 WHEN ${preDone}=5 THEN 'ready' WHEN ${[...tasks,"departure","completion","feedback"].map(k=>status(k)+"!='pending'").join(" OR ")} THEN 'preparing' ELSE 'not_started' END AS stage FROM ops
)`;
const qOps=opCTE+` SELECT COUNT(*) AS confirmed_trips,
 COALESCE(SUM(stage='travelling'),0) AS travelling,COALESCE(SUM(stage='completed'),0) AS completed,
 COALESCE(SUM(stage='ready'),0) AS ready,COALESCE(SUM(stage='not_started'),0) AS not_started,COALESCE(SUM(stage='preparing'),0) AS preparing,
 COALESCE(SUM(stage NOT IN ('completed','travelling') AND departure BETWEEN (SELECT today FROM params) AND (SELECT soon FROM params)),0) AS departing_7,
 COALESCE(SUM(stage NOT IN ('completed','travelling') AND departure BETWEEN (SELECT today FROM params) AND (SELECT next30 FROM params)),0) AS departing_30,
 COALESCE(SUM(stage NOT IN ('completed','travelling') AND pre_done<5),0) AS pretrip_pending,
 COALESCE(SUM(stage NOT IN ('completed','travelling') AND COALESCE(departure,'')=''),0) AS undated,
 ${tasks.map(k=>"COALESCE(SUM(stage NOT IN ('completed','travelling') AND NOT ("+resolved(k)+")),0) AS pending_"+k).join(",")},
 COALESCE(SUM(stage='completed' AND NOT (${resolved("feedback")})),0) AS pending_feedback FROM stages`;
const qUpcoming=opCTE+` SELECT case_id,booking_code,destination,employee_name,departure,return_date,pre_done,stage
 FROM stages WHERE stage NOT IN ('completed','travelling') AND departure BETWEEN (SELECT today FROM params) AND (SELECT next30 FROM params)
 ORDER BY departure,case_id LIMIT 101`;
const qFollowups=scope+` SELECT COUNT(*) AS pending,COALESCE(SUM(julianday(f.due_at)<julianday((SELECT now_utc FROM params))),0) AS overdue,
 COALESCE(SUM(date(f.due_at,'+05:30')=(SELECT today FROM params)),0) AS due_today
 FROM crm_followups f JOIN scoped l ON l.id=f.lead_id WHERE f.status='pending'`;
const qDestinations=`SELECT MIN(${dest}) AS destination FROM crm_leads l WHERE ${notTest} GROUP BY ${dest} COLLATE NOCASE ORDER BY destination COLLATE NOCASE LIMIT 2001`;
const qEmployees="SELECT id,name,active FROM employee_accounts ORDER BY name,id LIMIT 2001";
const salesKeys=["new_leads","cohort_quoted","cohort_booked","cohort_lost","open_leads","quotations","quote_versions","quoted_leads","bookings","booking_value_minor"];
const financeKeys=["receipts_period_minor","supplier_paid_period_minor","confirmed_count","unconfirmed_count","confirmed_total_minor","received_confirmed_minor","customer_outstanding_minor","unconfirmed_received_minor","pending_verification_minor","supplier_cost_minor","supplier_paid_minor","supplier_outstanding_minor","supplier_unscheduled_minor","supplier_overdue_minor","supplier_due_minor","missing_cost_count","draft_cost_count","unknown_tax_count","reviewed_count","reviewed_net_sales_minor","reviewed_contribution_minor","refunded_review_count"];
function totals(rows,keys){
 const result=Object.fromEntries(keys.map(k=>[k,0]));
 for(const r of rows)for(const k of keys){const n=result[k]+r[k];if(!Number.isSafeInteger(n))throw Error("Unsafe numeric total");result[k]=n}
 return result;
}
const conversion=r=>r.new_leads?Math.round(r.cohort_booked/r.new_leads*10000)/100:null;
function group(rows,keys,dimension){
 const grouped=new Map();
 for(const r of rows){
  const id=dimension==="employee"?r.employee_id:r[dimension].toLowerCase();
  const label=dimension==="employee"?r.employee_name:r[dimension];
  if(!grouped.has(id))grouped.set(id,{id,label,...totals([],keys)});
  const g=grouped.get(id);for(const k of keys){g[k]+=r[k];if(!Number.isSafeInteger(g[k]))throw Error("Unsafe numeric total")}
 }
 return [...grouped.values()].sort((a,b)=>a.label.localeCompare(b.label)||String(a.id).localeCompare(String(b.id)));
}
export async function crmReportsApi(request,env,identity){
 const url=new URL(request.url),match=url.pathname.match(/^\/api\/(admin|employee)\/crm\/reports$/);
 if(!match)return null;
 if(!(match[1]==="admin"&&identity?.sub==="admin")&&!(match[1]==="employee"&&granted(identity,"reports.business_company","reports.financial_company")))return fail("Module access required.",403);
 if(request.method!=="GET")return fail("Method not allowed.",405);
 const now=new Date(),today=new Date(now.getTime()+19800000).toISOString().slice(0,10);
 const from=url.searchParams.get("from")??today.slice(0,7)+"-01",to=url.searchParams.get("to")??today;
 const rawEmployee=url.searchParams.get("employee")??"",destination=(url.searchParams.get("destination")??"").trim();
 const employee=rawEmployee===""?null:Number(rawEmployee);
 if(!dateOK(from)||!dateOK(to)||from>to||to>today||Date.parse(to)-Date.parse(from)>365*86400000)return fail("Choose a valid date range of up to 366 days, ending today or earlier.");
 if((employee!==null&&(!/^\d+$/.test(rawEmployee)||!Number.isSafeInteger(employee)||employee<0))||destination.length>254)return fail("Invalid report filter.");
 try{
  const db=env.DB,bind=[from,to,employee,destination,today,dayPlus(today,7),dayPlus(today,30),now.toISOString()];
  if(match[1]==="employee"&&!granted(identity,"reports.financial_company")){
   const [sales,statuses,trend,ops,upcoming,followups,destinations,employees]=(await db.batch([qSales,qStatus,qTrend,qOps,qUpcoming,qFollowups].map(q=>db.prepare(q).bind(...bind)).concat([db.prepare(qDestinations),db.prepare(qEmployees)]))).map(r=>r.results);
   if([sales,destinations,employees].some(r=>r.length>2000))return fail("Narrow the report filters.",422);
   const salesSummary=totals(sales,salesKeys);
   return reply({success:true,filters:{from,to,employee,destination},generated_at:now.toISOString(),today,options:{destinations:destinations.map(d=>d.destination),employees},sales:{summary:{...salesSummary,cohort_conversion:conversion(salesSummary)},by_employee:group(sales,salesKeys,"employee").map(r=>({...r,cohort_conversion:conversion(r)})),by_destination:group(sales,salesKeys,"destination").map(r=>({...r,cohort_conversion:conversion(r)})),by_source:group(sales,salesKeys,"source").map(r=>({...r,cohort_conversion:conversion(r)})),statuses},trend,operations:{...ops[0],upcoming:upcoming.slice(0,100),upcoming_limited:upcoming.length>100},followups:followups[0]});
  }
  const result=await db.batch([qSales,qStatus,qFinance,qTrend,qFinanceTrend,qOps,qUpcoming,qFollowups,qExtras].map(q=>db.prepare(q).bind(...bind)).concat([db.prepare(qDestinations),db.prepare(qEmployees)]));
  const [sales,statuses,finance,activityTrend,financeTrend,ops,upcoming,followups,extras,destinations,employees]=result.map(x=>x.results);
  if([sales,finance,destinations,employees].some(r=>r.length>2000))return fail("Reporting scope is too large for this view. Narrow the filters or contact support.",422);
  const salesSummary=totals(sales,salesKeys),financeSummary=totals(finance,financeKeys);
  return reply({success:true,filters:{from,to,employee,destination},generated_at:now.toISOString(),today,
   options:{destinations:destinations.map(d=>d.destination),employees},
   sales:{summary:{...salesSummary,cohort_conversion:conversion(salesSummary)},by_employee:group(sales,salesKeys,"employee").map(r=>({...r,cohort_conversion:conversion(r)})),by_destination:group(sales,salesKeys,"destination").map(r=>({...r,cohort_conversion:conversion(r)})),by_source:group(sales,salesKeys,"source").map(r=>({...r,cohort_conversion:conversion(r)})),statuses},
   finance:{summary:{...financeSummary,...extras[0],retained_current_minor:financeSummary.received_confirmed_minor+financeSummary.unconfirmed_received_minor-extras[0].refunds_current_minor},by_employee:group(finance,financeKeys,"employee"),by_destination:group(finance,financeKeys,"destination")},
   trend:mergeTrend(activityTrend,financeTrend),operations:{...ops[0],upcoming:upcoming.slice(0,100),upcoming_limited:upcoming.length>100},followups:followups[0]});
 }catch(e){
  const message=String(e?.message);
  const kind=/no such (?:table|column)/i.test(message)?"missing_schema":/too many terms in compound SELECT/i.test(message)?"query_limit":"query_or_runtime";
  console.error("MIS query failed",{kind});
  return fail(kind==="missing_schema"?"Reports could not be loaded. Check CRM database schema and try again.":kind==="query_limit"?"Reports could not be loaded due to a database query limit. Contact support.":"Reports could not be loaded. Please retry or contact support.",503);
 }
}


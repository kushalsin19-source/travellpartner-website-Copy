import {granted} from "./employee-permissions.js";
// Super Admin-only, read-only operational profitability. All amounts in paise.
// Calculations use the current records; this is not an accrual or statutory P&L.
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const fail=(message,status=400)=>reply({success:false,message},status);
const dayOK=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const live="c.is_test=0 AND c.booking_code IS NOT NULL AND c.confirmed_at IS NOT NULL AND c.booking_code NOT LIKE 'TP-TEST-%'";
const confirmedDay="date(c.confirmed_at,'+05:30')";
const completed="CASE WHEN json_valid(o.tasks_json) THEN json_extract(o.tasks_json,'$.completion.status')='done' ELSE 0 END";
const validReturn="date(o.end_date,'+0 days')=o.end_date AND o.end_date<=(SELECT today FROM params)";
const taxField=key=>`CASE WHEN json_valid(v.package_snapshot) THEN CASE WHEN json_type(v.package_snapshot,'$.pricing.${key}')='integer' THEN json_extract(v.package_snapshot,'$.pricing.${key}') END END`;
const params="WITH params(start_day,end_day,today) AS (VALUES(?,?,?))";
const casesSQL=params+`, records AS (
 SELECT c.id,c.booking_code,c.total_minor,${confirmedDay} AS confirmed_day,
 CASE WHEN (${completed}) AND (${validReturn}) THEN o.end_date END AS completed_day,
 COALESCE(NULLIF(TRIM(l.destination),''),'(Not specified)') AS destination,
 COALESCE(l.assigned_employee_id,0) AS employee_id,
 CASE WHEN l.assigned_employee_id IS NULL THEN 'Unassigned' ELSE COALESCE(e.name,'Employee #'||l.assigned_employee_id) END AS employee,
 v.currency,v.selling_price_minor,${taxField("gst_minor")} AS gst,${taxField("tcs_minor")} AS tcs,${taxField("subtotal_minor")} AS subtotal,
 COALESCE(r.reviewed,0) AS reviewed,
 (SELECT COUNT(*) FROM crm_supplier_services s WHERE s.case_id=c.id AND s.status!='voided') AS service_count,
 (SELECT COUNT(*) FROM crm_supplier_services s WHERE s.case_id=c.id AND s.status='planned') AS planned_count,
 COALESCE((SELECT SUM(s.cost_minor) FROM crm_supplier_services s WHERE s.case_id=c.id AND s.status!='voided'),0) AS supplier_cost_minor,
 COALESCE((SELECT SUM(x.amount_minor) FROM crm_finance_expenses x WHERE x.case_id=c.id AND x.voided_at IS NULL),0) AS direct_expenses_minor,
 COALESCE((SELECT SUM(rf.amount_minor) FROM crm_finance_refunds rf WHERE rf.case_id=c.id AND rf.voided_at IS NULL),0) AS refunded_minor
 FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id
 LEFT JOIN employee_accounts e ON e.id=l.assigned_employee_id
 LEFT JOIN crm_quotation_versions v ON v.id=c.quotation_version_id
 LEFT JOIN crm_supplier_costing_reviews r ON r.case_id=c.id
 LEFT JOIN crm_booking_operations o ON o.case_id=c.id
 WHERE ${live}
 AND (${confirmedDay} BETWEEN (SELECT start_day FROM params) AND (SELECT end_day FROM params)
 OR ((${completed}) AND (${validReturn}) AND o.end_date BETWEEN (SELECT start_day FROM params) AND (SELECT end_day FROM params)))
)
SELECT * FROM records ORDER BY id LIMIT 2001`;
const undatedSQL=params+` SELECT
 COALESCE(SUM(${confirmedDay} IS NULL OR ${confirmedDay}>(SELECT today FROM params)),0) AS undated_confirmed,
 COALESCE(SUM(CASE WHEN (${completed}) AND NOT COALESCE((${validReturn}),0) THEN 1 ELSE 0 END),0) AS undated_completed
 FROM crm_booking_cases c LEFT JOIN crm_booking_operations o ON o.case_id=c.id WHERE ${live}`;
const expensesSQL=`SELECT substr(paid_on,1,7) AS month,category,COUNT(*) AS count,SUM(amount_minor) AS amount_minor
 FROM crm_finance_expenses WHERE case_id IS NULL AND voided_at IS NULL AND paid_on BETWEEN ? AND ?
 GROUP BY month,category ORDER BY month,category LIMIT 2001`;
const categories=["refund","tax","missing_cost","cost_review"];
const reasonText={refund:"Refund needs contractual/tax reconciliation",tax:"Accepted quotation totals or taxes inconsistent",missing_cost:"Supplier costs missing",cost_review:"Supplier costing not reviewed / still planned"};
const integer=n=>Number.isSafeInteger(n);
const nonnegative=n=>integer(n)&&n>=0;
function safe(n){if(!integer(n))throw Error("Unsafe numeric total");return n;}
function add(a,b){return safe(a+b);}
function amount(n){if(!nonnegative(n))throw Error("Invalid recorded amount");return n;}
const margin=(value,sales)=>sales>0?Math.round(value/sales*10000)/100:null;
function normalize(r){
 for(const k of ["id","total_minor","service_count","planned_count","supplier_cost_minor","direct_expenses_minor","refunded_minor"])amount(r[k]);
 // Match Accounts & Finance booking estimate rules: do not treat cash refunds as pure revenue adjustments.
 let reason=null;
 if(r.refunded_minor>0)reason="refund";
 else if(r.currency!=="INR"||r.selling_price_minor!==r.total_minor||![r.gst,r.tcs,r.subtotal].every(nonnegative)||r.subtotal<r.gst||add(r.subtotal,r.tcs)!==r.total_minor)reason="tax";
 else if(r.service_count<1)reason="missing_cost";
 else if(r.reviewed!==1||r.planned_count>0)reason="cost_review";
 const net=reason?null:safe(r.total_minor-r.gst-r.tcs);
 const gross=net===null?null:safe(net-r.supplier_cost_minor);
 const contribution=gross===null?null:safe(gross-r.direct_expenses_minor);
 return {id:r.id,booking_code:r.booking_code,destination:r.destination,employee_id:r.employee_id,employee:r.employee,confirmed_day:r.confirmed_day,completed_day:r.completed_day,
  booking_value_minor:r.total_minor,recorded_supplier_cost_minor:r.supplier_cost_minor,direct_expenses_minor:r.direct_expenses_minor,recorded_refunds_minor:r.refunded_minor,
  eligible:!reason,reason,net_sales_minor:net,gross_profit_minor:gross,contribution_minor:contribution,
  gross_margin:net===null?null:margin(gross,net),contribution_margin:net===null?null:margin(contribution,net)};
}
function empty(){return {count:0,reviewed_count:0,excluded_count:0,booking_value_minor:0,excluded_booking_value_minor:0,recorded_refunds_minor:0,
 reviewed_net_sales_minor:0,reviewed_supplier_cost_minor:0,reviewed_direct_expenses_minor:0,reviewed_gross_profit_minor:0,reviewed_contribution_minor:0,
 reasons:Object.fromEntries(categories.map(k=>[k,0]))};}
function include(s,r){
 s.count=add(s.count,1);s.booking_value_minor=add(s.booking_value_minor,r.booking_value_minor);s.recorded_refunds_minor=add(s.recorded_refunds_minor,r.recorded_refunds_minor);
 if(!r.eligible){s.excluded_count=add(s.excluded_count,1);s.excluded_booking_value_minor=add(s.excluded_booking_value_minor,r.booking_value_minor);s.reasons[r.reason]=add(s.reasons[r.reason],1);return;}
 s.reviewed_count=add(s.reviewed_count,1);
 for(const [key,value] of [["reviewed_net_sales_minor",r.net_sales_minor],["reviewed_supplier_cost_minor",r.recorded_supplier_cost_minor],["reviewed_direct_expenses_minor",r.direct_expenses_minor],["reviewed_gross_profit_minor",r.gross_profit_minor],["reviewed_contribution_minor",r.contribution_minor]])s[key]=add(s[key],value);
}
function finish(s){return {...s,gross_margin:s.reviewed_count?margin(s.reviewed_gross_profit_minor,s.reviewed_net_sales_minor):null,contribution_margin:s.reviewed_count?margin(s.reviewed_contribution_minor,s.reviewed_net_sales_minor):null};}
function aggregate(rows){const s=empty();for(const r of rows)include(s,r);return finish(s);}
function grouped(rows,key){
 const map=new Map();
 for(const r of rows){const id=key==="destination"?r.destination.toLowerCase():r.employee_id;const label=key==="destination"?r.destination:r.employee;if(!map.has(id))map.set(id,{id,label,summary:empty()});include(map.get(id).summary,r);}
 return [...map.values()].map(g=>({id:g.id,label:g.label,...finish(g.summary)})).sort((a,b)=>b.reviewed_contribution_minor-a.reviewed_contribution_minor||a.label.localeCompare(b.label));
}
function opResult(s,general,undated){
 // A partial cohort is never presented as a company-wide net result.
 if(s.excluded_count||undated)return null;
 if(!s.count&&!general)return null;
 return safe(s.reviewed_contribution_minor-general);
}
function months(from,to){const list=[];let d=from.slice(0,7)+"-01";while(d<=to){list.push(d.slice(0,7));const n=new Date(d+"T00:00:00Z");n.setUTCMonth(n.getUTCMonth()+1);d=n.toISOString().slice(0,10);}return list;}
export async function crmProfitabilityApi(request,env,identity){
 const url=new URL(request.url),match=url.pathname.match(/^\/api\/(admin|employee)\/crm\/profitability$/);
 if(!match)return null;
 if(!(match[1]==="admin"&&identity?.sub==="admin")&&!(match[1]==="employee"&&granted(identity,"finance.profitability_company")))return fail("Module access required.",403);
 if(request.method!=="GET")return fail("Method not allowed.",405);
 const now=new Date(),today=new Date(now.getTime()+19800000).toISOString().slice(0,10);
 const from=url.searchParams.get("from")??today.slice(0,7)+"-01",to=url.searchParams.get("to")??today;
 const basis=url.searchParams.get("basis")??"confirmed",summaryOnly=url.searchParams.get("summary")??"0";
 if(!dayOK(from)||!dayOK(to)||from>to||to>today||Date.parse(to)-Date.parse(from)>365*86400000)return fail("Choose a valid date range of up to 366 days, ending today or earlier.");
 if(!["confirmed","completed"].includes(basis)||!["0","1"].includes(summaryOnly))return fail("Invalid profitability filter.");
 try{
  const db=env.DB,bind=[from,to,today];
  const [raw,undatedRows,expenses]=(await db.batch([db.prepare(casesSQL).bind(...bind),db.prepare(undatedSQL).bind(...bind),db.prepare(expensesSQL).bind(from,to)])).map(x=>x.results);
  if(raw.length>2000||expenses.length>2000)return fail("Too many records for this profitability view. Select a shorter period.",422);
  const undated=undatedRows[0];amount(undated.undated_confirmed);amount(undated.undated_completed);
  const rows=raw.map(normalize);
  const inRange=d=>dayOK(d)&&d>=from&&d<=to;
  const confirmed=rows.filter(r=>inRange(r.confirmed_day)),completed=rows.filter(r=>inRange(r.completed_day));
  const s=aggregate(confirmed),c=aggregate(completed);
  const expenseMap=new Map(),expenseCategories=new Map();let general=0;
  for(const x of expenses){
   amount(x.amount_minor);amount(x.count);general=add(general,x.amount_minor);
   expenseMap.set(x.month,add(expenseMap.get(x.month)||0,x.amount_minor));
   const cat=expenseCategories.get(x.category)||{category:x.category,count:0,amount_minor:0};cat.count=add(cat.count,x.count);cat.amount_minor=add(cat.amount_minor,x.amount_minor);expenseCategories.set(x.category,cat);
  }
  const result=opResult(c,general,undated.undated_completed);
  const response={success:true,filters:{from,to,basis},generated_at:now.toISOString(),today,confirmed:s,completed:c,
   general_expenses_minor:general,estimated_operating_result_minor:result,estimated_operating_margin:result===null?null:margin(result,c.reviewed_net_sales_minor),...undated};
  if(summaryOnly==="0"){
   const selected=basis==="confirmed"?confirmed:completed;
   response.details={by_destination:grouped(selected,"destination"),by_employee:grouped(selected,"employee"),bookings:selected,reason_labels:reasonText,
    general_expense_categories:[...expenseCategories.values()].sort((a,b)=>b.amount_minor-a.amount_minor||a.category.localeCompare(b.category)),
    monthly:months(from,to).map(month=>{
     const m=aggregate(completed.filter(r=>r.completed_day.slice(0,7)===month)),overhead=expenseMap.get(month)||0;
     return {month,...m,general_expenses_minor:overhead,estimated_operating_result_minor:opResult(m,overhead,undated.undated_completed)};
    })};
  }
  return reply(response);
 }catch(e){console.error("Profitability report failed",{kind:/no such (?:table|column)/i.test(String(e?.message))?"missing_schema":"query_or_numeric"});return fail("Profitability could not be loaded. Verify existing CRM costing and finance schema, then retry.",503);}
}


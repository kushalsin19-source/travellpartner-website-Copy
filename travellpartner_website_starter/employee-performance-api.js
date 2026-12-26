import {granted} from "./employee-permissions.js";
const reply=(b,status=200)=>Response.json(b,{status,headers:{"Cache-Control":"no-store"}});
export async function employeePerformanceApi(request,env,identity){
 if(new URL(request.url).pathname!=="/api/employee/crm/performance")return null;
 if(!granted(identity,"performance.view_own"))return reply({success:false,message:"Own performance access required."},403);
 if(request.method!=="GET")return reply({success:false},405);
 const db=env.DB,id=identity.id;
 const results=await db.batch([
 db.prepare("SELECT status,COUNT(*) AS count FROM crm_leads WHERE assigned_employee_id=? AND NOT EXISTS(SELECT 1 FROM crm_booking_cases c WHERE c.lead_id=crm_leads.id AND c.is_test=1) GROUP BY status ORDER BY status").bind(id),
 db.prepare("SELECT COUNT(DISTINCT q.lead_id) AS quoted_leads,COUNT(v.id) AS versions FROM crm_quotations q JOIN crm_quotation_versions v ON v.quotation_id=q.id JOIN crm_leads l ON l.id=q.lead_id WHERE l.assigned_employee_id=? AND NOT EXISTS(SELECT 1 FROM crm_booking_cases c WHERE c.lead_id=l.id AND c.is_test=1)").bind(id),
 db.prepare("SELECT COUNT(*) AS confirmed_count,COALESCE(SUM(c.total_minor),0) AS booking_value_minor FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id WHERE l.assigned_employee_id=? AND c.is_test=0 AND c.booking_code IS NOT NULL AND c.confirmed_at IS NOT NULL").bind(id)
 ]);
 return reply({success:true,lead_statuses:results[0].results,quotations:results[1].results[0],bookings:results[2].results[0]});
}

import {granted,paymentCompany,paymentAssigned,canBookingView} from "./employee-permissions.js";
import {validateQuotationTravelDates} from "./crm-travel-date-check.js";
async function reviewBookingPayment(request,env,identity,m){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=m[1]==="admin"&&identity?.sub==="admin",company=m[1]==="employee"&&granted(identity,"payments.verify_company"),assigned=m[1]==="employee"&&granted(identity,"payments.verify_assigned");
 if(!admin&&!company&&!assigned)return reply({success:false},403);
 const actor=admin?"admin":"employee:"+identity.id,wide=admin||company;
 if(request.method!=="PUT")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);
 let raw="",size=0;const decoder=new TextDecoder();while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return reply({success:false},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
 let b;try{b=JSON.parse(raw)}catch{return reply({success:false},400)}
 if(!b||!["verified","rejected"].includes(b.status)||typeof b.note!=="string"||!b.note.trim()||b.note.length>2000||(b.status==="verified"&&b.receipt_checked!==true&&b.simulated!==true))return reply({success:false,message:"Record review note and confirm actual receipt for verification"},400);
 const lead=Number(m[2]),payment=Number(m[3]),db=env.DB;
 if(!Number.isSafeInteger(lead)||!Number.isSafeInteger(payment)||lead<1||payment<1)return reply({success:false},400);
 const booking=await db.prepare("SELECT c.is_test FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id WHERE c.lead_id=? AND (?=1 OR l.assigned_employee_id=?)").bind(lead,wide?1:0,admin?null:identity.id).first();
 if(!booking)return reply({success:false},404);
 if(b.status==="verified"&&(booking.is_test===1?(b.simulated!==true||b.receipt_checked===true):(b.receipt_checked!==true||b.simulated===true)))return reply({success:false,message:"Use the correct live or simulated verification mode"},400);
 const code=(booking.is_test===1?"TP-TEST-":"TP-BK-")+lead.toString().padStart(6,"0"),note=b.note.trim()+" [review "+crypto.randomUUID()+"]";
 const reviewed="EXISTS(SELECT 1 FROM crm_booking_payments p JOIN crm_booking_cases c ON c.id=p.case_id WHERE p.id=? AND c.lead_id=? AND p.status='verified' AND p.review_note=?)";
 try{
 const result=await db.batch([
 db.prepare("UPDATE crm_booking_payments SET status=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP,review_note=? WHERE id=? AND status='pending' AND (?=1 OR submitted_by!=?) AND case_id IN (SELECT c.id FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id WHERE l.id=? AND l.status NOT IN ('lost','closed') AND c.is_test=? AND (?=1 OR l.assigned_employee_id=?))").bind(b.status,actor,note,payment,admin?1:0,actor,lead,booking.is_test,wide?1:0,admin?null:identity.id),
 db.prepare("UPDATE crm_booking_cases SET booking_code=?,confirmed_at=CURRENT_TIMESTAMP WHERE lead_id=? AND booking_code IS NULL AND "+reviewed+" AND ((SELECT COALESCE(SUM(amount_minor),0) FROM crm_booking_payments WHERE case_id=crm_booking_cases.id AND status='verified')-COALESCE((SELECT SUM(r.amount_minor) FROM crm_finance_refunds r WHERE r.case_id=crm_booking_cases.id AND r.voided_at IS NULL),0))>=advance_required_minor").bind(code,lead,payment,lead,note),
 db.prepare("INSERT INTO crm_lead_status_history(lead_id,old_status,new_status,actor) SELECT id,status,'confirmed',? FROM crm_leads WHERE id=? AND status NOT IN ('confirmed','lost','closed') AND "+reviewed+" AND EXISTS(SELECT 1 FROM crm_booking_cases WHERE lead_id=? AND booking_code IS NOT NULL AND is_test=0)").bind(actor,lead,payment,lead,note,lead),
 db.prepare("UPDATE crm_leads SET status='confirmed',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status NOT IN ('confirmed','lost','closed') AND "+reviewed+" AND EXISTS(SELECT 1 FROM crm_booking_cases WHERE lead_id=? AND booking_code IS NOT NULL AND is_test=0)").bind(lead,payment,lead,note,lead)
 ]);
 if(result[0].meta.changes!==1)return reply({success:false,message:"Payment already reviewed or unavailable"},409);
 return reply({success:true,status:b.status,booking_confirmed:result[1].meta.changes===1});
 }catch{return reply({success:false,message:"Payment review could not be completed"},409)}
}
async function submitBookingPayment(request,env,identity,m){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=m[1]==="admin"&&identity?.sub==="admin",employee=m[1]==="employee"&&identity?.role==="employee"&&!identity.must_change_password&&Number.isSafeInteger(identity.id)&&granted(identity,"payments.record_assigned","payments.record_company");
 if(!admin&&!employee)return reply({success:false},403);
 if(request.method!=="POST")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);
 let raw="",size=0;const decoder=new TextDecoder();while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>700000){await reader.cancel();return reply({success:false},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
 let b;try{b=JSON.parse(raw)}catch{return reply({success:false},400)}
 const ref=typeof b?.transaction_reference==="string"?b.transaction_reference.trim().toUpperCase():"",date=b?.paid_on;
 if(!b||!Number.isSafeInteger(b.amount_minor)||b.amount_minor<1||b.amount_minor>100000000000||!["upi","bank_transfer","card","cash","payment_link","other"].includes(b.mode)||!ref||ref.length>150||typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date>new Date(Date.now()+19800000).toISOString().slice(0,10))return reply({success:false,message:"Enter valid payment amount, mode, reference and date"},400);
 let bytes=null,mime=null;if(b.evidence){const match=typeof b.evidence==="string"&&b.evidence.match(/^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/);if(!match)return reply({success:false,message:"Use JPEG or PNG evidence"},400);try{bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));mime=match[1]}catch{return reply({success:false},400)}if(bytes.length>500000||bytes.length<8||(mime==="image/png"?![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v):bytes[0]!==255||bytes[1]!==216||bytes[2]!==255))return reply({success:false,message:"Invalid or oversized image"},400)}
 const id=Number(m[2]),db=env.DB,actor=admin?"admin":"employee:"+identity.id;if(!Number.isSafeInteger(id)||id<1)return reply({success:false},400);
 const scope=[id,admin||granted(identity,"payments.record_company")?1:0,admin?null:identity.id];
 const statements=[db.prepare("INSERT INTO crm_booking_payments(case_id,amount_minor,mode,transaction_reference,paid_on,submitted_by) SELECT c.id,?,?,?,?,? FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id WHERE l.id=? AND (?=1 OR l.assigned_employee_id=?) AND l.status NOT IN ('lost','closed') AND ?<=c.total_minor-COALESCE((SELECT SUM(amount_minor) FROM crm_booking_payments WHERE case_id=c.id AND status IN ('pending','verified')),0)+COALESCE((SELECT SUM(r.amount_minor) FROM crm_finance_refunds r WHERE r.case_id=c.id AND r.voided_at IS NULL),0)").bind(b.amount_minor,b.mode,ref,date,actor,...scope,b.amount_minor)];
 if(bytes)statements.push(db.prepare("INSERT INTO crm_booking_payment_evidence(payment_id,mime_type,image_data) SELECT p.id,?,? FROM crm_booking_payments p WHERE p.id=last_insert_rowid() AND changes()=1 AND p.transaction_reference=?").bind(mime,bytes,ref));
 try{const result=await db.batch(statements);if(result[0].meta.changes!==1)return reply({success:false,message:"Booking unavailable or amount exceeds unallocated balance"},409);return reply({success:true,status:"pending"},201)}catch{return reply({success:false,message:"Payment could not be recorded; check duplicate reference"},409)}
}
// Authenticated booking acceptance; payment verification is a separate operation.
export async function crmBookingsApi(request,env,identity){
 const testRoute=new URL(request.url).pathname.match(/^\/api\/admin\/crm\/leads\/(\d+)\/booking\/test-mode$/);
 if(testRoute){const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});if(identity?.sub!=="admin")return reply({success:false},403);if(request.method!=="PUT")return reply({success:false},405);const id=Number(testRoute[1]);if(!Number.isSafeInteger(id)||id<1)return reply({success:false},400);const result=await env.DB.prepare("UPDATE crm_booking_cases SET is_test=1 WHERE lead_id=? AND is_test=0 AND booking_code IS NULL AND NOT EXISTS(SELECT 1 FROM crm_booking_payments WHERE case_id=crm_booking_cases.id AND status='verified')").bind(id).run();return result.meta.changes===1?reply({success:true}):reply({success:false,message:"Only unconfirmed bookings without verified receipts can be classified as test"},409);}
 const evidenceRoute=new URL(request.url).pathname.match(/^\/api\/(admin|employee)\/crm\/leads\/(\d+)\/booking\/payments\/(\d+)\/evidence$/);
 if(evidenceRoute){const admin=evidenceRoute[1]==="admin"&&identity?.sub==="admin",staff=evidenceRoute[1]==="employee"&&granted(identity,"payments.verify_company","payments.verify_assigned");if(!admin&&!staff)return new Response(null,{status:403});if(request.method!=="GET")return new Response(null,{status:405});const row=await env.DB.prepare("SELECT e.mime_type,e.image_data FROM crm_booking_payment_evidence e JOIN crm_booking_payments p ON p.id=e.payment_id JOIN crm_booking_cases c ON c.id=p.case_id JOIN crm_leads l ON l.id=c.lead_id WHERE c.lead_id=? AND p.id=? AND (?=1 OR l.assigned_employee_id=?)").bind(Number(evidenceRoute[2]),Number(evidenceRoute[3]),admin||granted(identity,"payments.verify_company")?1:0,admin?null:identity.id).first();return row?new Response(new Uint8Array(row.image_data),{headers:{"Content-Type":row.mime_type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}}):new Response(null,{status:404});}
 const listRoute=new URL(request.url).pathname.match(/^\/api\/(admin|employee)\/crm\/bookings$/);
 if(listRoute){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=listRoute[1]==="admin"&&identity?.sub==="admin",employee=listRoute[1]==="employee"&&identity?.role==="employee"&&!identity.must_change_password&&Number.isSafeInteger(identity.id)&&canBookingView(identity);
 if(!admin&&!employee)return reply({success:false},403);
 if(request.method!=="GET")return reply({success:false},405);
 const after=Number(new URL(request.url).searchParams.get("after")||0);if(!Number.isSafeInteger(after)||after<0)return reply({success:false},400);
 const test=new URL(request.url).searchParams.get("mode")==="test"?1:0;
 const rows=await env.DB.prepare("SELECT c.id,c.is_test,c.lead_id,c.booking_code,c.total_minor,c.advance_required_minor,c.accepted_at,c.confirmed_at,l.customer_name,l.destination,l.travel_date,l.assigned_employee_id,q.title AS quotation_title,v.version,COALESCE(SUM(CASE WHEN p.status='verified' THEN p.amount_minor ELSE 0 END),0) AS received_minor,COALESCE(SUM(CASE WHEN p.status='pending' THEN p.amount_minor ELSE 0 END),0) AS pending_minor,COALESCE((SELECT SUM(r.amount_minor) FROM crm_finance_refunds r WHERE r.case_id=c.id AND r.voided_at IS NULL),0) AS refunded_minor FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id JOIN crm_quotation_versions v ON v.id=c.quotation_version_id JOIN crm_quotations q ON q.id=v.quotation_id LEFT JOIN crm_booking_payments p ON p.case_id=c.id WHERE c.id>? AND c.is_test=? AND (?=1 OR l.assigned_employee_id=?) GROUP BY c.id ORDER BY c.id LIMIT 101").bind(after,test,admin||paymentCompany(identity)?1:0,admin?null:identity.id).all();
 const bookings=rows.results.slice(0,100).map(x=>({...x,balance_minor:Math.max(0,x.total_minor-x.received_minor),retained_minor:x.received_minor-x.refunded_minor,status:x.received_minor-x.refunded_minor>x.total_minor?"overpayment_review":x.refunded_minor>0?"refund_recorded":x.booking_code?(x.received_minor>=x.total_minor?"fully_paid":"confirmed"):(x.pending_minor>0?"verification_pending":"awaiting_advance")}));
 return reply({success:true,bookings,next_after:rows.results.length>100?bookings.at(-1).id:null});
 }
 const reviewRoute=new URL(request.url).pathname.match(/^\/api\/(admin|employee)\/crm\/leads\/(\d+)\/booking\/payments\/(\d+)\/review$/);if(reviewRoute)return reviewBookingPayment(request,env,identity,reviewRoute);
 const paymentRoute=new URL(request.url).pathname.match(/^\/api\/(admin|employee)\/crm\/leads\/(\d+)\/booking\/payments$/);if(paymentRoute)return submitBookingPayment(request,env,identity,paymentRoute);
 const m=new URL(request.url).pathname.match(/^\/api\/(admin|employee)\/crm\/leads\/(\d+)\/booking$/);
 if(!m)return null;
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=m[1]==="admin"&&identity?.sub==="admin";
 const employee=m[1]==="employee"&&identity?.role==="employee"&&Number.isSafeInteger(identity.id)&&!identity.must_change_password&&(request.method==="GET"?canBookingView(identity):granted(identity,"bookings.manage_assigned"));
 if(!admin&&!employee)return reply({success:false},403);
 const id=Number(m[2]),db=env.DB,actor=admin?"admin":"employee:"+identity.id;
 if(!Number.isSafeInteger(id)||id<1)return reply({success:false},400);
 const wide=admin||request.method==="GET"&&paymentCompany(identity);
 const scope=[id,wide?1:0,admin?null:identity.id];
 const lead=await db.prepare("SELECT id,status FROM crm_leads WHERE id=? AND (?=1 OR assigned_employee_id=?)").bind(...scope).first();
 if(!lead)return reply({success:false},404);
 if(request.method==="GET"){
 const booking=await db.prepare("SELECT b.*,COALESCE((SELECT SUM(amount_minor) FROM crm_booking_payments WHERE case_id=b.id AND status='verified'),0) AS received_minor,COALESCE((SELECT SUM(r.amount_minor) FROM crm_finance_refunds r WHERE r.case_id=b.id AND r.voided_at IS NULL),0) AS refunded_minor FROM crm_booking_cases b JOIN crm_leads l ON l.id=b.lead_id WHERE l.id=? AND (?=1 OR l.assigned_employee_id=?)").bind(...scope).first();
 const payments=booking&&(admin||paymentCompany(identity)||paymentAssigned(identity))?await db.prepare("SELECT p.id,p.amount_minor,p.mode,p.transaction_reference,p.paid_on,p.submitted_by,p.submitted_at,p.status,p.reviewed_by,p.reviewed_at,p.review_note,EXISTS(SELECT 1 FROM crm_booking_payment_evidence e WHERE e.payment_id=p.id) AS has_evidence FROM crm_booking_payments p JOIN crm_booking_cases c ON c.id=p.case_id JOIN crm_leads l ON l.id=c.lead_id WHERE c.id=? AND (?=1 OR l.assigned_employee_id=?) ORDER BY p.id DESC").bind(booking.id,wide?1:0,admin?null:identity.id).all():{results:[]};
 return reply({success:true,booking:booking?{...booking,balance_minor:Math.max(0,booking.total_minor-booking.received_minor),retained_minor:booking.received_minor-booking.refunded_minor}:null,payments:payments.results});
 }
 if(request.method!=="POST")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);
 let raw="",size=0;const decoder=new TextDecoder();while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return reply({success:false},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
 let b;try{b=JSON.parse(raw)}catch{return reply({success:false},400)}
 if(!b||!Number.isSafeInteger(b.version_id)||b.version_id<1||typeof b.acceptance_note!=="string"||!b.acceptance_note.trim()||b.acceptance_note.length>2000)return reply({success:false,message:"Select a quotation version and record customer acceptance"},400);
 const v=await db.prepare("SELECT v.id,v.package_snapshot,v.selling_price_minor,v.currency FROM crm_quotation_versions v JOIN crm_quotations q ON q.id=v.quotation_id JOIN crm_leads l ON l.id=q.lead_id WHERE v.id=? AND l.id=? AND (?=1 OR l.assigned_employee_id=?) AND v.status IN ('draft','shared','accepted') AND l.status NOT IN ('confirmed','lost','closed')").bind(b.version_id,...scope).first();
 if(!v)return reply({success:false,message:"Quotation version is unavailable for acceptance"},409);
 const p=JSON.parse(v.package_snapshot),total=v.selling_price_minor,advance=p.payment?.advance_minor;
 const dateReview=validateQuotationTravelDates(p);
 if(dateReview.errors.length)return reply({success:false,message:"Travel date consistency check: "+dateReview.errors.join(" | ")},400);
 if(v.currency!=="INR"||!Number.isSafeInteger(total)||!Number.isSafeInteger(advance)||advance<1||advance>total)return reply({success:false,message:"Revise quotation to include a valid advance schedule"},400);
 if(p.quotation_valid_until&&p.quotation_valid_until<new Date(Date.now()+19800000).toISOString().slice(0,10))return reply({success:false,message:"Quotation validity has expired"},409);
 try{
 const results=await db.batch([
 db.prepare("INSERT INTO crm_booking_cases(lead_id,quotation_version_id,total_minor,advance_required_minor,accepted_by,acceptance_note) SELECT l.id,v.id,?,?,?,? FROM crm_leads l JOIN crm_quotations q ON q.lead_id=l.id JOIN crm_quotation_versions v ON v.quotation_id=q.id WHERE v.id=? AND l.id=? AND (?=1 OR l.assigned_employee_id=?) AND l.status NOT IN ('confirmed','lost','closed') AND v.status IN ('draft','shared','accepted') AND NOT EXISTS(SELECT 1 FROM crm_booking_cases WHERE lead_id=l.id)").bind(total,advance,actor,b.acceptance_note.trim(),v.id,...scope),
 db.prepare("UPDATE crm_quotation_versions SET status='accepted' WHERE id=? AND EXISTS(SELECT 1 FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id WHERE c.quotation_version_id=? AND l.id=? AND (?=1 OR l.assigned_employee_id=?))").bind(v.id,v.id,...scope)
 ]);
 if(results[0].meta.changes!==1)return reply({success:false,message:"Booking case already exists or quotation changed"},409);
 return reply({success:true,status:"awaiting_payment"},201);
 }catch{return reply({success:false,message:"Could not record acceptance"},409)}
}




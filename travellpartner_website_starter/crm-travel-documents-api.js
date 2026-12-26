import {canDocumentsView,granted} from "./employee-permissions.js";
// Customer travel documents. Append-only revisions; no send, payment, or booking mutation.
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const fail=(message,status=400)=>reply({success:false,message},status);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const isDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const isTime=v=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const scope="c.is_test=0 AND c.booking_code IS NOT NULL AND c.confirmed_at IS NOT NULL AND c.booking_code NOT LIKE 'TP-TEST-%' AND (?=1 OR l.assigned_employee_id=?)";
const base=" FROM crm_booking_cases c JOIN crm_leads l ON l.id=c.lead_id";
const withQuote=base+" JOIN crm_quotation_versions q ON q.id=c.quotation_version_id LEFT JOIN crm_booking_operations o ON o.case_id=c.id";
const bookingSelect="SELECT c.id,c.booking_code,c.confirmed_at,c.quotation_version_id,l.customer_name,l.destination,l.travel_date,l.travellers,o.start_date,o.end_date,o.revision AS operations_revision,q.version AS quote_version,q.package_snapshot";
const latest="(SELECT MAX(d.revision) FROM crm_travel_document_versions d WHERE d.case_id=c.id)";
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
class Invalid extends Error{}
const text=(v,max,label,required=false)=>{
 if(typeof v!=="string"||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)||(required&&!v.trim()))throw new Invalid("Enter valid "+label+" (max "+max+" characters).");
 return v.trim();
};
const date=(v,label,required=false)=>{if(v===""&&!required)return "";if(!isDate(v))throw new Invalid("Enter a valid "+label+".");return v};
const time=(v,label)=>{if(v==="")return "";if(!isTime(v))throw new Invalid("Enter a valid "+label+" in HH:MM format.");return v};
const safe=(v,max)=>typeof v==="string"?v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"").slice(0,max).trim():"";
const items=(v,max)=>Array.isArray(v)?v.filter(object).slice(0,max):[];
function quoteObject(raw){try{const v=JSON.parse(raw);return object(v)?v:{}}catch{return {}}}
function company(q){
 const s=object(q.company_information)?q.company_information:{};
 return {name:safe(s.name,150)||"Travellpartner",phone:safe(s.phone,50),email:safe(s.email,254),website:safe(s.website,1000)};
}
function metadata(row,q){
 return {case_id:row.id,booking_code:row.booking_code,customer_name:safe(row.customer_name,200),destination:safe(q.destination,200)||safe(row.destination,200),quote_version:row.quote_version,company:company(q)};
}
const goodDate=v=>isDate(v)?v:"";
function seed(row,q){
 const m=metadata(row,q),start=row.operations_revision?goodDate(row.start_date):goodDate(row.travel_date)||goodDate(q.travel_date);
 return {
  start_date:start,end_date:goodDate(row.end_date),travellers:positive(row.travellers)?String(row.travellers)+" traveller(s)":"",
  emergency_contact:m.company.phone,guest_notes:"",
  hotels:items(q.accommodation,30).map(h=>({
   city:safe(h.city,200),hotel:safe(h.hotel,254),address:"",check_in:goodDate(h.check_in),check_out:goodDate(h.check_out),
   rooms:items(h.rooms,20).map(r=>[positive(r.quantity)?r.quantity+" ×":"",safe(r.room_type,200),safe(r.meal_plan,50),Number.isSafeInteger(r.adults)?r.adults+" adults":"",Number.isSafeInteger(r.children)&&r.children>0?r.children+" children":"",positive(r.extra_beds)?r.extra_beds+" extra beds":"",positive(r.children_without_bed)?r.children_without_bed+" children without bed":""].filter(Boolean).join(" · ")).join("\n").slice(0,6000),
   reference:"",contact:"",notes:""
  })),
  transport:items(q.transportation,100).filter(t=>t.mode!=="Self-arranged").map(t=>({
   service:safe(t.service,100),mode:safe(t.mode,50),from:safe(t.from,254),to:safe(t.to,254),date:goodDate(t.date),time:isTime(t.pickup_time)?t.pickup_time:"",
   vehicle:[safe(t.vehicle,150),positive(t.vehicles)?String(t.vehicles)+" vehicle(s)":""] .filter(Boolean).join(" · "),meeting_point:"",reference:"",contact:"",notes:""
  })),
  activities:[],
  itinerary:items(q.itinerary_days,90).map(d=>({date:goodDate(d.date),title:safe(d.title,254),description:safe(d.description,6000),overnight:safe(d.overnight,200),meals:Array.isArray(d.meals)?d.meals.filter(v=>["Breakfast","Lunch","Dinner"].includes(v)).join(", "):"",transfer:safe(d.transfer,50)})),
  itinerary_text:items(q.itinerary_days,90).length?"":safe(q.itinerary,20000)
 };
}
// Only the declared guest-facing fields survive validation, even if a client submits extra keys.
const definitions={
 hotels:{max:30,fields:{city:200,hotel:254,address:600,check_in:"date",check_out:"date",rooms:6000,reference:200,contact:200,notes:1500},required:["city","hotel","check_in","check_out","rooms","reference"]},
 transport:{max:100,fields:{service:100,mode:50,from:254,to:254,date:"date",time:"time",vehicle:200,meeting_point:600,reference:200,contact:200,notes:1500},required:["service","mode","from","to","date"]},
 activities:{max:100,fields:{name:254,date:"date",time:"time",location:600,reference:200,contact:200,notes:1500},required:["name","date","location","reference"]},
 itinerary:{max:90,fields:{date:"date",title:254,description:6000,overnight:200,meals:100,transfer:100},required:["date","title","description"]}
};
function validateDocument(v,final){
 if(!object(v))throw new Invalid("Document details required.");
 const d={start_date:date(v.start_date,"departure date",final),end_date:date(v.end_date,"return date",final),travellers:text(v.travellers,1000,"traveller details",final),emergency_contact:text(v.emergency_contact,300,"emergency contact",final),guest_notes:text(v.guest_notes,3000,"guest instructions"),itinerary_text:text(v.itinerary_text,20000,"free-text itinerary")};
 if(d.start_date&&d.end_date&&d.end_date<d.start_date)throw new Invalid("Return date cannot be before departure.");
 for(const [kind,def] of Object.entries(definitions)){
  if(!Array.isArray(v[kind])||v[kind].length>def.max)throw new Invalid("Invalid "+kind+" entries (maximum "+def.max+").");
  d[kind]=v[kind].map((row,i)=>{
   if(!object(row))throw new Invalid("Invalid "+kind+" entry.");
   const r={};
   for(const [key,max] of Object.entries(def.fields)){
    const label=kind+" "+(i+1)+" "+key.replaceAll("_"," "),required=final&&def.required.includes(key);
    r[key]=max==="date"?date(row[key],label,required):max==="time"?time(row[key],label):text(row[key],max,label,required);
   }
   if(kind==="hotels"&&r.check_in&&r.check_out&&r.check_out<=r.check_in)throw new Invalid("Hotel check-out must be after check-in.");
   if(final){
    if(kind==="transport"&&!r.reference&&!r.contact)throw new Invalid("Transport "+(i+1)+": add a confirmation reference or guest contact.");
    for(const key of ["date","check_in","check_out"])if(r[key]&&(r[key]<d.start_date||r[key]>d.end_date))throw new Invalid(kind+" "+(i+1)+" date is outside the trip.");
   }
   return r;
  });
 }
 if(d.itinerary.length&&d.itinerary_text)throw new Invalid("Use either structured itinerary days or free-text itinerary, not both.");
 return d;
}
async function readBody(request){
 const reader=request.body?.getReader();if(!reader)throw new Invalid("Request body required.");
 const decoder=new TextDecoder();let raw="",size=0;
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1200000){await reader.cancel();throw new Invalid("Travel document is too large. Shorten the details.")}raw+=decoder.decode(value,{stream:true})}
 raw+=decoder.decode();
 try{return JSON.parse(raw)}catch{throw new Invalid("Invalid JSON.")}
}
const rowMeta=r=>({revision:r.revision,status:r.status,created_at:r.created_at,created_by:r.created_by,reason:r.reason});
function documentRow(r){return {...rowMeta(r),snapshot:JSON.parse(r.snapshot_json)}}
const page=(v,label)=>{const raw=v??"0",n=Number(raw);if(!/^\d+$/.test(raw)||!Number.isSafeInteger(n)||n<0)throw new Invalid("Invalid "+label+".");return n};
async function list(db,args,url){
 const after=page(url.searchParams.get("after"),"page"),search=text(url.searchParams.get("q")??"",200,"search"),filter=url.searchParams.get("status")??"";
 if(!["","none","draft","final"].includes(filter))throw new Invalid("Invalid status.");
 const rows=(await db.prepare("SELECT c.id,c.booking_code,l.customer_name,l.destination,l.travel_date,d.revision,d.status,d.created_at"+base+" LEFT JOIN crm_travel_document_versions d ON d.case_id=c.id AND d.revision="+latest+" WHERE "+scope+" AND c.id>? AND (?='' OR instr(lower(c.booking_code),lower(?))>0 OR instr(lower(l.customer_name),lower(?))>0 OR instr(lower(COALESCE(l.destination,'')),lower(?))>0) AND (?='' OR COALESCE(d.status,'none')=?) ORDER BY c.id LIMIT 101").bind(...args,after,search,search,search,search,filter,filter).all()).results;
 const bookings=rows.slice(0,100);return reply({success:true,bookings,next_after:rows.length>100?bookings.at(-1).id:null});
}
async function detail(db,args,id){
 // Same scoped D1 batch for booking, current revision, and history.
 const [b,d,h]=(await db.batch([
  db.prepare(bookingSelect+withQuote+" WHERE "+scope+" AND c.id=?").bind(...args,id),
  db.prepare("SELECT d.*"+base+" JOIN crm_travel_document_versions d ON d.case_id=c.id AND d.revision="+latest+" WHERE "+scope+" AND c.id=?").bind(...args,id),
  db.prepare("SELECT d.revision,d.status,d.reason,d.created_by,d.created_at"+base+" JOIN crm_travel_document_versions d ON d.case_id=c.id WHERE "+scope+" AND c.id=? ORDER BY d.revision DESC LIMIT 51").bind(...args,id)
 ])).map(r=>r.results);
 const row=b[0];if(!row)return fail("Confirmed live booking not found.",404);
 const q=quoteObject(row.package_snapshot),booking=metadata(row,q);
 return reply({success:true,booking,seed:d.length?null:seed(row,q),current:d.length?documentRow(d[0]):null,history:h.slice(0,50).map(rowMeta),history_next:h.length>50?h[49].revision:null});
}
async function historyPage(db,args,id,url){
 const before=page(url.searchParams.get("before"),"history page");if(!before)throw new Invalid("Invalid history page.");
 const [booking,history]=(await db.batch([db.prepare("SELECT c.id"+base+" WHERE "+scope+" AND c.id=?").bind(...args,id),db.prepare("SELECT d.revision,d.status,d.reason,d.created_by,d.created_at"+base+" JOIN crm_travel_document_versions d ON d.case_id=c.id WHERE "+scope+" AND c.id=? AND d.revision<? ORDER BY d.revision DESC LIMIT 51").bind(...args,id,before)])).map(x=>x.results);
 if(!booking.length)return fail("Confirmed live booking not found.",404);
 const rows=history;
 return reply({success:true,history:rows.slice(0,50).map(rowMeta),history_next:rows.length>50?rows[49].revision:null});
}
async function revisionDetail(db,args,id,revision){
 const row=await db.prepare("SELECT d.*,"+latest+" AS latest_revision"+base+" JOIN crm_travel_document_versions d ON d.case_id=c.id WHERE "+scope+" AND c.id=? AND d.revision=?").bind(...args,id,revision).first();
 if(!row)return fail("Travel document revision not found.",404);
 return reply({success:true,document:documentRow(row),is_latest:row.revision===row.latest_revision});
}
async function save(db,args,id,actor,request){
 const body=await readBody(request);
 if(!object(body)||!Number.isSafeInteger(body.base_revision)||body.base_revision<0||body.base_revision>=1000000||!["draft","final"].includes(body.status))throw new Invalid("Reload the booking before saving.");
 const final=body.status==="final";
 if(final&&body.review_confirmed!==true)throw new Invalid("Confirm that the included services, dates and guest instructions have been reviewed.");
 const reason=text(body.reason,1000,"revision reason",body.base_revision>0),document=validateDocument(body.document,final);
 const row=await db.prepare(bookingSelect+withQuote+" WHERE "+scope+" AND c.id=?").bind(...args,id).first();
 if(!row)return fail("Confirmed live booking not found.",404);
 const meta=metadata(row,quoteObject(row.package_snapshot));
 if(final&&(!meta.customer_name||!meta.destination))throw new Invalid("Complete customer name and destination on the booking before finalizing.");
 const snapshot=JSON.stringify({booking:meta,document});
 if(new TextEncoder().encode(snapshot).length>1200000)throw new Invalid("Travel document is too large.");
 // Atomic check of latest revision, live booking, accepted quote and employee assignment.
 const revision=body.base_revision+1;
 const res=await db.prepare("INSERT INTO crm_travel_document_versions(case_id,revision,quotation_version_id,status,snapshot_json,reason,created_by) SELECT c.id,?,c.quotation_version_id,?,?,?,?"+base+" WHERE "+scope+" AND c.id=? AND c.quotation_version_id=? AND COALESCE("+latest+",0)=? ON CONFLICT(case_id,revision) DO NOTHING").bind(revision,body.status,snapshot,reason,actor,...args,id,row.quotation_version_id,body.base_revision).run();
 if(res.meta.changes!==1)return fail("Booking access or document revision changed. Reload before saving.",409);
 return reply({success:true,revision,status:body.status},201);
}
export async function crmTravelDocumentsApi(request,env,identity){
 const url=new URL(request.url),m=url.pathname.match(/^\/api\/(admin|employee)\/crm\/travel-documents(?:\/(\d+)(?:\/(history|revisions\/(\d+)))?)?$/);
 if(!m)return null;
 const admin=m[1]==="admin"&&identity?.sub==="admin",employee=m[1]==="employee"&&identity?.role==="employee"&&positive(identity.id)&&identity.must_change_password===false&&(request.method==="GET"?canDocumentsView(identity):granted(identity,"documents.manage_assigned"));
 if(!admin&&!employee)return fail("Travel documents access unavailable.",403);
 const args=[admin?1:0,admin?null:identity.id],db=env.DB;
 try{
  if(!m[2])return request.method==="GET"?await list(db,args,url):fail("Method not allowed.",405);
  const id=Number(m[2]);if(!positive(id))return fail("Invalid booking.");
  if(m[3]){
   if(request.method!=="GET")return fail("Method not allowed.",405);
   if(m[3]==="history")return await historyPage(db,args,id,url);
   const rev=Number(m[4]);if(!positive(rev))return fail("Invalid revision.");
   return await revisionDetail(db,args,id,rev);
  }
  if(request.method==="GET")return await detail(db,args,id);
  if(request.method==="POST")return await save(db,args,id,admin?"admin":"employee:"+identity.id,request);
  return fail("Method not allowed.",405);
 }catch(e){if(e instanceof Invalid)return fail(e.message);console.error("Travel documents request failed",{kind:/no such (table|column)/i.test(String(e?.message))?"missing_schema":"query_or_runtime"});return fail("Travel documents could not be loaded or saved. Check deployment and retry.",503)}
}


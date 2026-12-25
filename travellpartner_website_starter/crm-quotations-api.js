import {validateQuotationTravelDates} from "./crm-travel-date-check.js";
import {validateFlightSnapshot} from "./crm-flight-snapshot.js";
const PAYMENT_KEY="crm_payment_settings_v1";
async function readPaymentSettings(db){
 const row=await db.prepare("SELECT setting_value FROM site_settings WHERE setting_key=? ORDER BY id DESC LIMIT 1").bind(PAYMENT_KEY).first();
 return row?JSON.parse(row.setting_value):null;
}
async function paymentSettingsApi(request,env,identity){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 if(identity?.sub!=="admin")return reply({success:false},403);
 if(request.method==="GET")return reply({success:true,settings:await readPaymentSettings(env.DB)});
 if(request.method!=="PUT")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);
 let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>180000){await reader.cancel();return reply({success:false},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
 let settings;
 try{const b=JSON.parse(raw),str=(k,max)=>{if(typeof b[k]!=="string"||b[k].length>max)throw Error("Invalid "+k);return b[k].trim()};
 settings={beneficiary:str("beneficiary",150),bank_name:str("bank_name",150),account_number:str("account_number",35),ifsc:str("ifsc",11).toUpperCase(),branch:str("branch",150),upi_id:str("upi_id",150),instructions:str("instructions",2000),advance_percent:b.advance_percent};
 if(!settings.beneficiary||!settings.bank_name||!/^\d{6,35}$/.test(settings.account_number)||! /^[A-Z]{4}0[A-Z0-9]{6}$/.test(settings.ifsc)||!Number.isInteger(settings.advance_percent)||settings.advance_percent<1||settings.advance_percent>100)throw Error("Enter valid bank details and advance percentage");
 const qr=b.qr_image??"";if(typeof qr!=="string"||qr.length>150000||(qr&&!/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(qr)))throw Error("Upload a valid PNG payment QR image");settings.qr_image=qr;const link=b.payment_link??"";if(typeof link!=="string"||link.length>2000)throw Error("Invalid payment link");settings.payment_link=link.trim();if(settings.payment_link){let u;try{u=new URL(settings.payment_link)}catch{throw Error("Enter a valid HTTPS payment link")}if(u.protocol!=="https:"||u.username||u.password||!u.hostname.includes("."))throw Error("Enter a valid HTTPS payment link");settings.payment_link=u.href;}
 if(settings.upi_id&&!/^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$/.test(settings.upi_id))throw Error("Invalid UPI ID");
 }catch(e){return reply({success:false,message:e.message},400)}
 await env.DB.batch([env.DB.prepare("DELETE FROM site_settings WHERE setting_key=?").bind(PAYMENT_KEY),env.DB.prepare("INSERT INTO site_settings(setting_key,setting_value) VALUES(?,?)").bind(PAYMENT_KEY,JSON.stringify(settings))]);
 return reply({success:true,settings});
}
const GENERAL_TERMS_KEY="crm_general_terms_v1";
async function readGeneralTerms(db){const row=await db.prepare("SELECT setting_value FROM site_settings WHERE setting_key=? ORDER BY id DESC LIMIT 1").bind(GENERAL_TERMS_KEY).first();return row?.setting_value||""}
async function generalTermsApi(request,env,identity){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 if(identity?.sub!=="admin")return reply({success:false},403);
 if(request.method==="GET")return reply({success:true,terms:await readGeneralTerms(env.DB)});
 if(request.method!=="PUT")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>80000){await reader.cancel();return reply({success:false},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
 let terms;try{const b=JSON.parse(raw);if(typeof b.terms!=="string"||b.terms.length>12000)throw Error("Enter up to 12000 characters");terms=b.terms.trim()}catch(e){return reply({success:false,message:e.message},400)}
 await env.DB.batch([env.DB.prepare("DELETE FROM site_settings WHERE setting_key=?").bind(GENERAL_TERMS_KEY),env.DB.prepare("INSERT INTO site_settings(setting_key,setting_value) VALUES(?,?)").bind(GENERAL_TERMS_KEY,terms)]);
 return reply({success:true,terms});
}
const CANCELLATION_KEY="crm_cancellation_terms_v1";
async function readCancellationTerms(db){const row=await db.prepare("SELECT setting_value FROM site_settings WHERE setting_key=? ORDER BY id DESC LIMIT 1").bind(CANCELLATION_KEY).first();return row?.setting_value||""}
async function cancellationTermsApi(request,env,identity){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 if(identity?.sub!=="admin")return reply({success:false},403);
 if(request.method==="GET")return reply({success:true,terms:await readCancellationTerms(env.DB)});
 if(request.method!=="PUT")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>80000){await reader.cancel();return reply({success:false},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
 let terms;try{const b=JSON.parse(raw);if(typeof b.terms!=="string"||b.terms.length>12000)throw Error("Enter up to 12000 characters");terms=b.terms.trim()}catch(e){return reply({success:false,message:e.message},400)}
 await env.DB.batch([env.DB.prepare("DELETE FROM site_settings WHERE setting_key=?").bind(CANCELLATION_KEY),env.DB.prepare("INSERT INTO site_settings(setting_key,setting_value) VALUES(?,?)").bind(CANCELLATION_KEY,terms)]);
 return reply({success:true,terms});
}
function policyDestination(value){return String(value??"").trim().toLowerCase().replace(/\s+/g," ")}
async function readDestinationTerms(db,destination){const key="crm_destination_terms_v1:"+policyDestination(destination);const row=await db.prepare("SELECT setting_value FROM site_settings WHERE setting_key=? ORDER BY id DESC LIMIT 1").bind(key).first();return row?.setting_value||""}
async function destinationTermsApi(request,env,identity){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 if(identity?.sub!=="admin")return reply({success:false},403);
 const destinations=(await env.DB.prepare("SELECT DISTINCT name FROM destinations ORDER BY name").all()).results.map(x=>x.name);
 const destination=new URL(request.url).searchParams.get("destination");
 if(request.method==="GET"&&!destination)return reply({success:true,destinations});
 if(!destination||!destinations.some(x=>policyDestination(x)===policyDestination(destination)))return reply({success:false,message:"Select an existing destination"},400);
 if(request.method==="GET")return reply({success:true,terms:await readDestinationTerms(env.DB,destination)});
 if(request.method!=="PUT")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>80000){await reader.cancel();return reply({success:false},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
 let terms;try{const b=JSON.parse(raw);if(typeof b.terms!=="string"||b.terms.length>12000)throw Error("Enter up to 12000 characters");terms=b.terms.trim()}catch(e){return reply({success:false,message:e.message},400)}
 const key="crm_destination_terms_v1:"+policyDestination(destination);
 await env.DB.batch([env.DB.prepare("DELETE FROM site_settings WHERE setting_key=?").bind(key),env.DB.prepare("INSERT INTO site_settings(setting_key,setting_value) VALUES(?,?)").bind(key,terms)]);
 return reply({success:true,terms});
}
const COMPANY_KEY="crm_company_information_v1";
async function readCompanyInformation(db){const row=await db.prepare("SELECT setting_value FROM site_settings WHERE setting_key=? ORDER BY id DESC LIMIT 1").bind(COMPANY_KEY).first();return row?JSON.parse(row.setting_value):null}
async function companyInformationApi(request,env,identity){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 if(identity?.sub!=="admin")return reply({success:false},403);
 if(request.method==="GET")return reply({success:true,settings:await readCompanyInformation(env.DB)});
 if(request.method!=="PUT")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>80000){await reader.cancel();return reply({success:false},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
 let settings;try{const b=JSON.parse(raw);settings={};for(const [key,max] of Object.entries({name:150,address:1000,phone:50,email:254,website:1000,google_review_link:2000,why_book:6000,rating_date:10})){const v=b[key]??"";if(typeof v!=="string"||v.length>max)throw Error("Invalid "+key);settings[key]=v.trim()}
 for(const key of ["website","google_review_link"]){if(settings[key]){const u=new URL(settings[key]);if(u.protocol!=="https:"||u.username||u.password)throw Error("Use HTTPS links");settings[key]=u.href}}
 const rating=b.google_rating??null,count=b.review_count??null;if(rating!==null&&(!Number.isFinite(rating)||rating<1||rating>5||!Number.isInteger(count)||count<1||!settings.google_review_link||!/^\d{4}-\d{2}-\d{2}$/.test(settings.rating_date)))throw Error("Rating requires verified review count, date and review link");
 settings.google_rating=rating;settings.review_count=rating===null?null:count;
 }catch(e){return reply({success:false,message:e.message},400)}
 await env.DB.batch([env.DB.prepare("DELETE FROM site_settings WHERE setting_key=?").bind(COMPANY_KEY),env.DB.prepare("INSERT INTO site_settings(setting_key,setting_value) VALUES(?,?)").bind(COMPANY_KEY,JSON.stringify(settings))]);return reply({success:true,settings});
}
export async function crmQuotationsApi(request,env,identity){
 if(new URL(request.url).pathname==="/api/admin/crm/company-information")return companyInformationApi(request,env,identity);
 if(new URL(request.url).pathname==="/api/admin/crm/destination-terms")return destinationTermsApi(request,env,identity);
 if(new URL(request.url).pathname==="/api/admin/crm/general-terms")return generalTermsApi(request,env,identity);
 if(new URL(request.url).pathname==="/api/admin/crm/cancellation-terms")return cancellationTermsApi(request,env,identity);
 if(new URL(request.url).pathname==="/api/admin/crm/payment-settings")return paymentSettingsApi(request,env,identity);
 const url=new URL(request.url),m=url.pathname.match(/^\/api\/(admin|employee)\/crm\/leads\/(\d+)\/quotations(\/context)?$/);
 if(!m)return quotationVersions(request,env,identity);
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=m[1]==="admin"&&identity?.sub==="admin";
 const employee=m[1]==="employee"&&identity?.role==="employee"&&Number.isSafeInteger(identity.id)&&!identity.must_change_password&&identity.permissions?.includes("quotations.manage_assigned");
 if(!admin&&!employee)return reply({success:false},403);
 const id=Number(m[2]);if(!Number.isSafeInteger(id)||id<1)return reply({success:false},400);
 const db=env.DB,actor=admin?"admin":"employee:"+identity.id;
 const guard="id=? AND (?=1 OR assigned_employee_id=?)",args=[id,admin?1:0,admin?null:identity.id];
 try{
 if(!await db.prepare("SELECT id FROM crm_leads WHERE "+guard).bind(...args).first())return reply({success:false},404);
 if(m[3]){
  if(!employee)return reply({success:false},403);
  if(request.method!=="GET")return reply({success:false},405);
  const settings=await readPaymentSettings(db);
  return reply({success:true,settings:settings?{advance_percent:settings.advance_percent}:null});
 }
 if(request.method==="GET"){
 const after=Number(url.searchParams.get("after")||0);if(!Number.isSafeInteger(after)||after<0)return reply({success:false},400);
 const r=await db.prepare("SELECT q.id,q.title,q.created_by,q.created_at FROM crm_quotations q WHERE q.lead_id=? AND q.id>? AND EXISTS(SELECT 1 FROM crm_leads WHERE "+guard+") ORDER BY q.id LIMIT 101").bind(id,after,...args).all();
 const items=r.results.slice(0,100);return reply({success:true,items,next:r.results.length>100?items[99].id:null});
 }
 if(request.method!=="POST")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();return reply({success:false},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
 let b;try{b=JSON.parse(raw)}catch{return reply({success:false},400)}
 if(typeof b?.title!=="string"||!b.title.trim()||b.title.length>254)return reply({success:false,message:"Quotation title required"},400);
 const row=await db.prepare("INSERT INTO crm_quotations(lead_id,title,created_by) SELECT id,?,? FROM crm_leads WHERE "+guard+" RETURNING id").bind(b.title.trim(),actor,...args).first();
 return row?reply({success:true,id:row.id},201):reply({success:false},404);
 }catch{return reply({success:false,message:"Unable to process quotation request"},500)}
}

async function quotationVersions(request,env,identity){
 const url=new URL(request.url),m=url.pathname.match(/^\/api\/(admin|employee)\/crm\/leads\/(\d+)\/quotations\/(\d+)\/versions$/);
 if(!m)return null;
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const admin=m[1]==="admin"&&identity?.sub==="admin";
 const employee=m[1]==="employee"&&identity?.role==="employee"&&Number.isSafeInteger(identity.id)&&!identity.must_change_password&&identity.permissions?.includes("quotations.manage_assigned");
 if(!admin&&!employee)return reply({success:false},403);
 const lead=Number(m[2]),qid=Number(m[3]);if(![lead,qid].every(x=>Number.isSafeInteger(x)&&x>0))return reply({success:false},400);
 const db=env.DB,actor=admin?"admin":"employee:"+identity.id;
 const scope="SELECT q.id FROM crm_quotations q JOIN crm_leads l ON l.id=q.lead_id WHERE q.id=? AND l.id=? AND (?=1 OR l.assigned_employee_id=?)",args=[qid,lead,admin?1:0,admin?null:identity.id];
 try{
 if(!await db.prepare(scope).bind(...args).first())return reply({success:false},404);
 if(request.method==="GET"){
 const after=Number(url.searchParams.get("after")||0);if(!Number.isSafeInteger(after)||after<0)return reply({success:false},400);
 const r=await db.prepare("SELECT id,version,revision_reason,package_snapshot,currency,selling_price_minor,status,created_by,created_at FROM crm_quotation_versions WHERE quotation_id IN ("+scope+") AND version>? ORDER BY version LIMIT 21").bind(...args,after).all();
 const items=r.results.slice(0,20).map(x=>({...x,package_snapshot:JSON.parse(x.package_snapshot)}));return reply({success:true,items,next:r.results.length>20?items[19].version:null});
 }
 if(request.method!=="POST")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1400000){await reader.cancel();return reply({success:false},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
 let b,snapshot,total,reason,base;
 try{
 b=JSON.parse(raw);base=b.base_version;if(!Number.isSafeInteger(base)||base<0||base>=2147483647)throw Error("Invalid base version");
 const str=(v,max=2000,label="Revision reason")=>{if(v==null)return "";if(typeof v!=="string")throw Error(label+" must be text");const value=v.trim();if(value.length>max)throw Error(label+" exceeds "+max+" characters (entered "+value.length+")");return value};
 reason=str(b.revision_reason);if(base>0&&!reason)throw Error("Revision reason required");
 const p=b.package_snapshot;if(!p||typeof p!=="object")throw Error("Package details required");
 const land=p.land_selling_price_minor;if(!Number.isSafeInteger(land)||land<0||land>100000000000)throw Error("Invalid land selling price");
 const flights=validateFlightSnapshot(p.flights??{mode:"none"});
 const validity=str(p.quotation_valid_until,10,"quotation validity");if(validity&&(!/^\d{4}-\d{2}-\d{2}$/.test(validity)||!Number.isFinite(Date.parse(validity))||new Date(validity).toISOString().slice(0,10)!==validity))throw Error("Invalid quotation validity date");
 snapshot={quotation_valid_until:validity,destination:str(p.destination,200,"destination"),duration:str(p.duration,100,"duration"),travel_date:str(p.travel_date,40,"travel date"),category:str(p.category,50,"category"),itinerary:str(p.itinerary,20000,"itinerary"),hotels:str(p.hotels,10000,"hotels"),transfers:str(p.transfers,5000,"transfers"),inclusions:str(p.inclusions,5000,"inclusions"),exclusions:str(p.exclusions,5000,"exclusions"),terms:str(p.terms,5000,"terms"),land_selling_price_minor:land,flights};
 let hotelImageBytes=0;
 const hotelImages=images=>{if(images==null)return [];if(!Array.isArray(images)||images.length>4)throw Error("Maximum four photos per hotel");return images.map(im=>{if(typeof im!=="string"||im.length>110000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(im))throw Error("Invalid hotel JPEG photo");hotelImageBytes+=im.length;if(hotelImageBytes>600000)throw Error("Hotel photos exceed combined size limit");return im})};
 const destinationPhotos=p.destination_photos??[];
 if(!Array.isArray(destinationPhotos)||destinationPhotos.length>5||destinationPhotos.some(x=>typeof x!=="string"||! /^(andaman|bali|bhutan|dubai|goa|himachal|kashmir|kerala|ladakh|malaysia|nepal|northeast|rajasthan|singapore|sri-lanka|thailand|uttarakhand|vietnam)\/photo-0[1-9]\.webp$/.test(x)))throw Error("Invalid destination photo selection");
 snapshot.destination_photos=[...new Set(destinationPhotos)];
 const stays=p.accommodation??[];if(!Array.isArray(stays)||stays.length>30)throw Error("Invalid hotel stays");
 const day=v=>{if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw Error("Invalid hotel date");return v};
 const qty=(v,min=0)=>{if(!Number.isSafeInteger(v)||v<min||v>10000)throw Error("Invalid room or occupancy count");return v};
 snapshot.accommodation=stays.map(h=>{const city=str(h.city,200,"city"),hotel=str(h.hotel,254,"hotel"),check_in=day(h.check_in),check_out=day(h.check_out),nights=(Date.parse(check_out)-Date.parse(check_in))/86400000;if(!city||!hotel||nights<=0||nights>365)throw Error("Enter hotel, city and valid stay dates");if(!Array.isArray(h.rooms)||!h.rooms.length||h.rooms.length>20)throw Error("Add room details");return {city,hotel,category:str(h.category,50,"category"),stars:str(h.stars,30,"stars"),check_in,check_out,nights,notes:str(h.notes,2000,"notes"),images:hotelImages(h.images),rooms:h.rooms.map(r=>{const room_type=str(r.room_type,200,"room type");if(!room_type)throw Error("Room category required");return {room_type,meal_plan:str(r.meal_plan,50,"meal plan"),quantity:qty(r.quantity,1),adults:qty(r.adults),children:qty(r.children),extra_beds:qty(r.extra_beds),children_without_bed:qty(r.children_without_bed)}})}});
 const days=p.itinerary_days??[];if(!Array.isArray(days)||days.length>90)throw Error("Invalid itinerary days");
 snapshot.itinerary_days=days.map((d,i)=>{const title=str(d.title,254,"title"),description=str(d.description,6000,"description"),date=d.date?day(d.date):"";if(!title||!description)throw Error("Day title and description required");const meals=d.meals??[];if(!Array.isArray(meals)||meals.some(m=>!["Breakfast","Lunch","Dinner"].includes(m)))throw Error("Invalid meals");const transfer=str(d.transfer,50,"transfer");if(!["","Private","Shared (SIC)","Self-arranged","Not applicable"].includes(transfer))throw Error("Invalid transfer type");return {day:i+1,date,title,description,overnight:str(d.overnight,200,"overnight"),meals:[...new Set(meals)],transfer}});
 const transport=p.transportation??[];if(!Array.isArray(transport)||transport.length>100)throw Error("Invalid transportation records");
 snapshot.transportation=transport.map(t=>{const service=str(t.service,50,"service"),mode=str(t.mode,50,"mode"),from=str(t.from,254,"from"),to=str(t.to,254,"to"),date=t.date?day(t.date):"",vehicle=str(t.vehicle,100,"vehicle"),pickup_time=str(t.pickup_time,10,"pickup time");if(!["Airport pickup","Airport drop","Intercity transfer","Local sightseeing","Full-day disposal","Railway transfer","Other"].includes(service)||!["Private","Shared (SIC)","Self-arranged"].includes(mode)||!from||!to)throw Error("Enter valid transportation service, mode and route");if(pickup_time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(pickup_time))throw Error("Invalid pickup time");const vehicles=t.vehicles??1;if(!Number.isSafeInteger(vehicles)||vehicles<1||vehicles>100)throw Error("Invalid vehicle count");return {service,mode,from,to,date,vehicle,vehicles,pickup_time,notes:str(t.notes,2000,"notes")}});
 if(!snapshot.destination||!snapshot.duration)throw Error("Destination and duration required");
 const dateReview=validateQuotationTravelDates(snapshot);
 if(dateReview.errors.length)throw Error("Travel date consistency check: "+dateReview.errors.join(" | "));
 const pricing=p.pricing??{gst_rate:0,discount_minor:0};
 const rate=pricing.gst_rate,discount=pricing.discount_minor;
 if(![0,5].includes(rate)||!Number.isSafeInteger(discount)||discount<0||discount>land)throw Error("Invalid land discount or GST rate");
 const taxable=land-discount,gst=Math.round(taxable*rate/100);
 snapshot.pricing={gst_rate:rate,discount_minor:discount,taxable_land_minor:taxable,gst_minor:gst,flight_minor:flights.selling_price_minor};
 const taxType=pricing.tcs_type??"legacy";
 if(!["legacy","domestic","overseas_tour","international_standalone"].includes(taxType))throw Error("Invalid TCS classification");
 const subtotal=taxable+gst+flights.selling_price_minor;
 const tcsRate=taxType==="overseas_tour"?2:0,tcs=Math.round(subtotal*tcsRate/100);
 Object.assign(snapshot.pricing,{tcs_type:taxType,tcs_rate:tcsRate,tcs_minor:tcs,subtotal_minor:subtotal});
 total=subtotal+tcs;if(!Number.isSafeInteger(total))throw Error("Invalid total");
 snapshot.destination_terms=await readDestinationTerms(db,snapshot.destination);
 snapshot.company_information=await readCompanyInformation(db);
 snapshot.general_terms=await readGeneralTerms(db);
 snapshot.cancellation_terms=await readCancellationTerms(db);
 const payment=await readPaymentSettings(db);
 if(payment){const percent=p.payment_schedule?.advance_percent??payment.advance_percent;const due=p.payment_schedule?.balance_due??"";if(!Number.isInteger(percent)||percent<1||percent>100)throw Error("Invalid advance percentage");if(due)day(due);const advance=Math.round(total*percent/100);snapshot.payment={...payment,advance_percent:percent,advance_minor:advance,balance_minor:total-advance,balance_due:due};}

 }catch(e){return reply({success:false,message:e.message},400)}
 const row=await db.prepare("INSERT INTO crm_quotation_versions(quotation_id,version,revision_reason,package_snapshot,currency,selling_price_minor,created_by) SELECT qid,?,?,?,?,?,? FROM (SELECT id AS qid FROM ("+scope+")) WHERE COALESCE((SELECT MAX(version) FROM crm_quotation_versions WHERE quotation_id=qid),0)=? AND NOT EXISTS(SELECT 1 FROM crm_quotation_versions WHERE quotation_id=qid AND status='accepted') RETURNING id,version").bind(base+1,base?reason:null,JSON.stringify(snapshot),"INR",total,actor,...args,base).first();
 return row?reply({success:true,...row,selling_price_minor:total},201):reply({success:false,message:"Quotation changed or accepted; reload before revising"},409);
 }catch{return reply({success:false,message:"Unable to process quotation version"},500)}
}



/* Employee-only adapter for the shared quotation builder. */
const $=id=>document.getElementById(id);
const employeeBase="https://travellpartner-admin-api.kushalsin19.workers.dev/api/employee";
const api=employeeBase+"/crm/leads",key="travellpartner_employee_token";
let selectedLead=null,leads=[],permissions=[],accessEpoch=0;
const guestCountFields=["adult_count","child_count","infant_count"];
const guestAgeGroups=[{key:"child",label:"Child",unit:"years"},{key:"infant",label:"Infant",unit:"months"}];
function leadGuestLabel(l){
 const total=l.travellers??"—";
 if(!guestCountFields.every(k=>Number.isSafeInteger(l[k])))return String(total);
 let text=total+" ("+l.adult_count+" adults, "+l.child_count+" children, "+l.infant_count+" infants)";
 for(const g of guestAgeGroups){const ages=l[g.key+"_ages"];if(Array.isArray(ages)&&ages.some(a=>a!==null))text+=" · "+g.label+" ages: "+ages.map(a=>a===null?"unknown":a+" "+g.unit).join(", ")}
 return text;
}
function node(tag,value){const e=document.createElement(tag);e.textContent=value??"";return e}
function clearLead(){accessEpoch++;selectedLead=null;$("detail").hidden=true;$("quoteList").replaceChildren();$("quoteTitle").value="";$("quoteMessage").textContent="";$("leadHeading").textContent="";$("leadInfo").textContent="";for(const d of document.querySelectorAll("dialog")){if(d.open)d.close();d.remove()}}
function revoke(message){clearLead();leads=[];permissions=[];$("leadSelect").replaceChildren();$("workspace").hidden=true;$("message").textContent=message}
async function request(url,options={}){
 const token=sessionStorage.getItem(key);if(!token){revoke("Sign in required.");location.replace("./");throw Error("Sign in required")}
 // Never send employee credentials to public or admin endpoints.
 if(!url.startsWith(employeeBase+"/"))throw Error("Invalid employee API endpoint");
 const r=await fetch(url,{...options,cache:"no-store",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"}});
 if(r.status===401){sessionStorage.removeItem(key);revoke("Session expired.");location.replace("./");throw Error("Session expired")}
 const d=await r.json();if(!r.ok||!d.success){if([403,404].includes(r.status))revoke("Quotation access unavailable. Refresh after checking permissions and assignment.");throw Error(d.message||"Request failed ("+r.status+")")}
 return d;
}
async function checkPermissions(){
 const {employee}=await request(employeeBase+"/me");permissions=employee.permissions||[];
 if(employee.must_change_password||!permissions.includes("leads.view_assigned")||!permissions.includes("quotations.manage_assigned")){revoke("Quotation access not assigned. Contact your administrator.");throw Error("Quotation access not assigned.")}
}
function quotationLeadAvailable(id){return selectedLead?.id===id&&!$("detail").hidden}
async function quotationPaymentSettings(id){return (await request(api+"/"+id+"/quotations/context")).settings}
function quotationCanAccept(){return permissions.includes("bookings.manage_assigned")}
async function verifyQuotationAccess(id,qid,vid){
 if(!quotationLeadAvailable(id))throw Error("Select an assigned lead first.");
 const epoch=accessEpoch;await checkPermissions();
 let after=0;do{const r=await request(api+"/"+id+"/quotations/"+qid+"/versions?after="+after);
 if(epoch!==accessEpoch||!quotationLeadAvailable(id))throw Error("Lead selection changed.");
 if(r.items.some(x=>x.id===vid))return;
 after=r.next;
 }while(after!==null);
 throw Error("Quotation version unavailable.");
}
async function selectLead(id){
 clearLead();const l=leads.find(x=>x.id===id);
 if(!l){if(id)$("message").textContent="This lead is not assigned to you.";return}
 selectedLead=l;$("leadHeading").textContent="TP-"+String(l.id).padStart(4,"0")+" · "+l.customer_name;$("leadInfo").textContent=[l.destination,l.travel_date,leadGuestLabel(l)].filter(Boolean).join(" | ");$("detail").hidden=false;$("message").textContent="";await loadQuotes(id);
}
let loadingWorkspace=false;
async function loadWorkspace(){
 if(loadingWorkspace)return;loadingWorkspace=true;$("refresh").disabled=true;
 const previous=selectedLead?.id||Number(new URLSearchParams(location.search).get("lead"));revoke("Checking assigned leads…");
 try{await checkPermissions();let after=0;do{const d=await request(api+"?after="+after);leads.push(...d.leads);if(d.next!==null&&(!Number.isSafeInteger(d.next)||d.next<=after))throw Error("Invalid pagination");after=d.next}while(after!==null);
 $("leadSelect").replaceChildren(new Option("Select an assigned lead",""));for(const l of leads)$("leadSelect").append(new Option("TP-"+String(l.id).padStart(4,"0")+" · "+l.customer_name+" · "+(l.destination||""),String(l.id)));
 $("workspace").hidden=false;$("message").textContent=leads.length?"":"No leads assigned to you.";
 if(previous){if(leads.some(l=>l.id===previous))$("leadSelect").value=String(previous);await selectLead(previous)}
 }catch(e){revoke(e.message)}finally{loadingWorkspace=false;$("refresh").disabled=false}
}
$("leadSelect").onchange=()=>selectLead(Number($("leadSelect").value));
$("refresh").onclick=loadWorkspace;
// If an assignment is revoked while a quotation is open, remove cached content.
let validating=false;
async function revalidate(){if(validating||loadingWorkspace||$("workspace").hidden)return;validating=true;try{await checkPermissions();if(selectedLead)await request(api+"/"+selectedLead.id+"/quotations/context")}catch(e){revoke(e.message)}finally{validating=false}}
window.addEventListener("focus",revalidate);setInterval(revalidate,60000);
window.addEventListener("DOMContentLoaded",loadWorkspace,{once:true});

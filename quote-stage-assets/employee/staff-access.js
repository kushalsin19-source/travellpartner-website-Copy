// Client-side convenience only. Worker is authoritative on every request.
export async function staffAccess(required=[]){
 const employee=new URL(location.href).searchParams.get("role")==="employee";
 if(!employee)return {employee:false,has:()=>true,tokenKey:"travellpartner_admin_token",role:"admin"};
 const tokenKey="travellpartner_employee_token",base="https://travellpartner-phase2b-api-staging.kushalsin19.workers.dev/api/employee";
 let perms=[],valid=false;
 function close(){valid=false;perms=[];document.body.replaceChildren();const text=document.createElement("p");text.textContent="Employee session or access expired. Please sign in again.";const a=document.createElement("a");a.href="../employee/";a.textContent="Employee workspace";document.body.append(text,a);}
 async function check(){try{const token=sessionStorage.getItem(tokenKey);if(!token)throw Error("Missing session");const r=await fetch(base+"/me",{cache:"no-store",headers:{Authorization:"Bearer "+token}});const d=await r.json();if(!r.ok||!d.success||d.employee.must_change_password)throw Error("Session unavailable");const next=d.employee.permissions;if(valid&&JSON.stringify(next)!==JSON.stringify(perms))throw Error("Permissions changed");if(required.length&&!required.some(p=>next.includes(p)))throw Error("Permission required");perms=next;valid=true;}catch{close();}}
 await check();if(!valid)throw Error("Employee access unavailable");
 window.addEventListener("focus",check);setInterval(check,30000);
 const nav=document.querySelector('header a[href*="dashboard"]');if(nav){nav.href="../employee/";nav.textContent="← Employee workspace";}
 return {employee:true,has:(...p)=>valid&&p.some(k=>perms.includes(k)),tokenKey,role:"employee"};
}

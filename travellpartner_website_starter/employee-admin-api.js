// Staging adapter: authenticate must be the existing verified admin-only function.
import {listEmployees,createEmployee,updateEmployee,replaceEmployeePermissions} from "./employee-management.js";
import {setEmployeeActive,resetEmployeePassword} from "./employee-lifecycle.js";
export async function employeeAdminApi(request,env,authenticate){
 const path=new URL(request.url).pathname;
 const match=/^\/api\/admin\/employees(?:\/(\d+)(?:\/(permissions|status|reset-password))?)?$/.exec(path);
 if(!match)return null;
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 const actor=await authenticate(request,env);
 if(actor?.sub!=="admin")return reply({success:false,message:"Unauthorized"},401);
 const id=match[1]?Number(match[1]):null,action=match[2],method=request.method;
 if(id!==null&&(!Number.isSafeInteger(id)||id<1))return reply({success:false,message:"Invalid ID"},400);
 try{
 if(method==="GET"&&id===null)return reply({success:true,employees:await listEmployees(env.DB,actor)});
 if(method==="GET"&&id!==null&&action==="permissions"){
 const employee=await env.DB.prepare("SELECT id FROM employee_accounts WHERE id=?").bind(id).first();
 if(!employee)return reply({success:false,message:"Employee not found"},404);
 const rows=await env.DB.prepare("SELECT permission FROM employee_permissions WHERE employee_id=? ORDER BY permission").bind(id).all();
 return reply({success:true,permissions:(rows.results||[]).map(row=>row.permission)});
 }
 if(!((method==="POST"&&id===null)||(method==="PUT"&&id!==null)))return reply({success:false,message:"Method not allowed"},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false,message:"Missing body"},400);
 let size=0;const decoder=new TextDecoder();let raw="";
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();return reply({success:false,message:"Body too large"},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
 let body;try{body=JSON.parse(raw);}catch{return reply({success:false,message:"Invalid JSON"},400);}
 if(!body||typeof body!=="object"||Array.isArray(body))return reply({success:false,message:"Invalid body"},400);
 if(id===null)return reply({success:true,employee:await createEmployee(env.DB,actor,body,env.EMPLOYEE_PASSWORD_PEPPER)},201);
 if(!await env.DB.prepare("SELECT id FROM employee_accounts WHERE id=?").bind(id).first())return reply({success:false,message:"Employee not found"},404);
 if(action==="permissions")await replaceEmployeePermissions(env.DB,actor,id,body.permissions);
 else if(action==="status")await setEmployeeActive(env.DB,actor,id,body.active);
 else if(action==="reset-password")await resetEmployeePassword(env.DB,actor,id,body.password,env.EMPLOYEE_PASSWORD_PEPPER);
 else await updateEmployee(env.DB,actor,id,body);
 return reply({success:true});
 }catch{return reply({success:false,message:"Unable to process employee request"},400);}
}

import {validateEmployeeClaims} from "./employee-auth.js";
import {changeOwnEmployeePassword} from "./employee-lifecycle.js";
import {reserveEmployeeLogin} from "./employee-rate-limit.js";
export async function employeeSessionApi(request,env,verify){
 const path=new URL(request.url).pathname;
 if(!["/api/employee/me","/api/employee/change-password"].includes(path))return null;
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 try{
 const secret=env.EMPLOYEE_SESSION_SECRET;
 if(typeof secret!=="string"||secret.length<32||secret===env.SESSION_SECRET)return reply({success:false},503);
 const auth=request.headers.get("Authorization")||"";
 if(!auth.startsWith("Bearer ")||auth.length>4096)return reply({success:false},401);
 const identity=await validateEmployeeClaims(env.DB,await verify(auth.slice(7),secret));
 if(!identity)return reply({success:false},401);
 if(path==="/api/employee/me"&&request.method==="GET")return reply({success:true,employee:identity});
 if(path!=="/api/employee/change-password"||request.method!=="POST")return reply({success:false},405);
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);
 let size=0,raw="";const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return reply({success:false},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
 const b=JSON.parse(raw);
 if(typeof b?.currentPassword!=="string"||typeof b.newPassword!=="string")return reply({success:false},400);
 if(!await reserveEmployeeLogin(env.DB,identity.email,request.headers.get("CF-Connecting-IP"),env.EMPLOYEE_RATE_SECRET))return reply({success:false,message:"Try again later"},429);
 return reply(await changeOwnEmployeePassword(env.DB,identity,b.currentPassword,b.newPassword,env.EMPLOYEE_PASSWORD_PEPPER));
 }catch{return reply({success:false,message:"Unable to process request"},400);}
}

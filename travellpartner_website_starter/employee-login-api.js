// Staging only: requires dedicated secrets and runtime testing before mounting.
import {verifyEmployeeCredentials} from "./employee-auth.js";
import {reserveEmployeeLogin} from "./employee-rate-limit.js";
export async function employeeLoginApi(request,env,sign){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
 if(request.method!=="POST")return reply({success:false},405);
 if(!env.EMPLOYEE_SESSION_SECRET||env.EMPLOYEE_SESSION_SECRET.length<32||!env.EMPLOYEE_RATE_SECRET||env.EMPLOYEE_RATE_SECRET.length<32||env.EMPLOYEE_SESSION_SECRET===env.SESSION_SECRET)return reply({success:false,message:"Login unavailable"},503);
 try{
 const reader=request.body?.getReader();if(!reader)return reply({success:false},400);
 let raw="",size=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return reply({success:false},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
 let b;try{b=JSON.parse(raw);}catch{return reply({success:false},400);}
 if(typeof b?.email!=="string"||b.email.length>254||typeof b.password!=="string"||new TextEncoder().encode(b.password).length>1024)return reply({success:false,message:"Invalid credentials"},400);
 if(!await reserveEmployeeLogin(env.DB,b.email,request.headers.get("CF-Connecting-IP"),env.EMPLOYEE_RATE_SECRET))return reply({success:false,message:"Too many attempts. Try again later."},429);
 const claims=await verifyEmployeeCredentials(env.DB,b.email,b.password,env.EMPLOYEE_PASSWORD_PEPPER);
 if(!claims)return reply({success:false,message:"Invalid credentials"},401);
 const now=Math.floor(Date.now()/1000);
 const token=await sign({...claims,iat:now,exp:now+3600},env.EMPLOYEE_SESSION_SECRET);
 const [updated]=await env.DB.batch([env.DB.prepare("UPDATE employee_accounts SET last_login_at=CURRENT_TIMESTAMP WHERE id=? AND active=1 AND session_version=?").bind(claims.employee_id,claims.session_version),env.DB.prepare("INSERT INTO employee_audit_log(employee_id,actor_role,action,resource_type,resource_id) SELECT id,'employee','login.success','employee',CAST(id AS TEXT) FROM employee_accounts WHERE id=? AND active=1 AND session_version=?").bind(claims.employee_id,claims.session_version)]);
 if(updated.meta.changes!==1)return reply({success:false,message:"Invalid credentials"},401);
 return reply({success:true,token,expiresIn:3600,must_change_password:claims.must_change_password});
 }catch{return reply({success:false,message:"Login unavailable"},503);}
}

// Staging only. Requires employee-login-limits.sql and a configured secret.
// Use Cloudflare-provided client IP, not user-supplied forwarding headers.
export async function reserveEmployeeLogin(db,email,ip,secret,purpose="login"){
 if(!["login","password-change"].includes(purpose))return false;
 if(typeof secret!=="string"||secret.length<32||typeof email!=="string"||email.length>254||typeof ip!=="string"||!ip||ip.length>64)return false;
 const enc=new TextEncoder();
 const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 async function digest(value){return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(value))),b=>b.toString(16).padStart(2,"0")).join("");}
 const now=Math.floor(Date.now()/1000),window=Math.floor(now/900);
 const keys=[await digest("ip:"+ip),await digest("account:"+purpose+":"+email.trim().toLowerCase())];
 for(let i=0;i<keys.length;i++){
 const row=await db.prepare("INSERT INTO employee_login_limits(bucket,window_id,attempts) VALUES(?,?,1) ON CONFLICT(bucket,window_id) DO UPDATE SET attempts=attempts+1 WHERE attempts<? RETURNING attempts").bind(keys[i],window,i===0?30:purpose==="login"?10:5).first();
 if(!row)return false;
 }
 return true;
}
export async function pruneEmployeeLoginLimits(db){
 return db.prepare("DELETE FROM employee_login_limits WHERE window_id<?").bind(Math.floor(Date.now()/900000)-1).run();
}

export async function clearEmployeeLoginAttempts(db,email,secret){
 const enc=new TextEncoder();const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const bucket=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode("account:login:"+email.trim().toLowerCase()))),b=>b.toString(16).padStart(2,"0")).join("");
 await db.prepare("DELETE FROM employee_login_limits WHERE bucket=? AND window_id=?").bind(bucket,Math.floor(Date.now()/900000)).run();
}

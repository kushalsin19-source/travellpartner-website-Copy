// Not connected to production authentication until integration and testing.
const ITERATIONS = 100000;
const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
const unhex = value => Uint8Array.from(value.match(/../g), b => parseInt(b, 16));
async function derive(password, salt, iterations, pepper) {
  if(typeof pepper!=="string" || !/^[a-fA-F0-9]{64}$/.test(pepper)) throw new Error("Password security configuration unavailable");
  const pepperKey=await crypto.subtle.importKey("raw",unhex(pepper),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const material=await crypto.subtle.sign("HMAC",pepperKey,encoder.encode(password));
  const key = await crypto.subtle.importKey("raw", material, "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations},key,256));
}
export async function hashEmployeePassword(password, pepper) {
  if (typeof password !== "string" || password.length < 12 || encoder.encode(password).length > 1024) throw new Error("Password must contain at least 12 characters and at most 1024 UTF-8 bytes.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return {password_hash:hex(await derive(password,salt,ITERATIONS,pepper)),password_salt:hex(salt),password_iterations:ITERATIONS};
}
export async function verifyEmployeePassword(password, record, pepper) {
  if(typeof password !== "string" || encoder.encode(password).length > 1024 || !record || !/^[a-f0-9]{32}$/.test(record.password_salt) || !/^[a-f0-9]{64}$/.test(record.password_hash) || record.password_iterations !== ITERATIONS) return false;
  const actual = await derive(password,unhex(record.password_salt),record.password_iterations,pepper);
  const expected = unhex(record.password_hash);
  let diff = 0;
  for(let i=0;i<expected.length;i++) diff |= actual[i]^expected[i];
  return diff===0;
}

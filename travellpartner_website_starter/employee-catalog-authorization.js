import {granted} from "./employee-permissions.js";
export function catalogRoute(path,method,identity){
 const m=path.match(/^\/api\/employee\/(packages|destinations)(?:\/(\d+)(?:\/(details|approve|unpublish|activate|deactivate))?)?$/);
 if(!m)return null;
 const [,module,id,action]=m,read=granted(identity,module+".view",module+".edit",module+".publish");
 // A publish grant includes catalogue read, but never editing. Delete and GitHub upload stay admin-only.
 if(method==="GET"&&(!id||module==="packages"&&action==="details"))return read?path.replace("/employee/","/admin/"):false;
 if((method==="POST"&&!id)||(method==="PUT"&&id&&(!action||module==="packages"&&action==="details")))return granted(identity,module+".edit")?path.replace("/employee/","/admin/"):false;
 if(method==="POST"&&id&&(module==="packages"?["approve","unpublish"]:["activate","deactivate"]).includes(action))return granted(identity,module+".publish")?path.replace("/employee/","/admin/"):false;
 return false;
}

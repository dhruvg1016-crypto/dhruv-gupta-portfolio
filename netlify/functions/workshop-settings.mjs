import { createHmac, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";

const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
function isAdmin(request){
  const secret=process.env.SESSION_SECRET;
  const cookie=request.headers.get("cookie")||"";
  const match=cookie.match(/(?:^|;\\s*)dg_admin_session=([0-9]+)\\.([a-f0-9]{64})(?:;|$)/);
  if(!secret||!match)return false;
  const expires=Number(match[1]),expected=createHmac("sha256",secret).update(String(expires)).digest("hex");
  const a=Buffer.from(match[2]),b=Buffer.from(expected);
  return expires>Math.floor(Date.now()/1000)&&a.length===b.length&&timingSafeEqual(a,b);
}
const store=()=>getStore({name:"live-workshop",consistency:"strong"});
export default async request=>{
  if(request.method==="GET"){
    try{return json(200,{workshop:await (await store()).get("published","json")||null});}
    catch{return json(500,{error:"Workshop details are temporarily unavailable."});}
  }
  if(request.method!=="POST")return json(405,{error:"Method not allowed"});
  if(!isAdmin(request))return json(401,{error:"Administrator login required."});
  const origin=request.headers.get("origin"),host=request.headers.get("host");
  if(!origin||!host||new URL(origin).host!==host)return json(403,{error:"Invalid request origin."});
  let body;try{body=await request.json()}catch{return json(400,{error:"Invalid request."})}
  try{
    const s=await store();
    if(body.clear===true){await s.delete("published");return json(200,{success:true,cleared:true});}
    const title=String(body.title||"").trim(),date=String(body.date||"").trim(),url=String(body.url||"").trim(),password=String(body.password||""),notes=String(body.notes||"").trim();
    if(!title||!/^https:\\/\\//i.test(url)||title.length>120||date.length>120||password.length>200||notes.length>500)return json(400,{error:"Enter a workshop title and a valid https:// joining URL. Keep details within the stated limits."});
    await s.setJSON("published",{title,date,url,password,notes,updatedAt:new Date().toISOString()});
    return json(200,{success:true});
  }catch{return json(500,{error:"Could not save workshop details. Check the Netlify Blobs configuration."});}
};
